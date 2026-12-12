package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
)

const vehicleSelect = `SELECT v.id, v.registration_number, v.capacity,
	v.home_station_id, hs.name, v.current_station_id, cs.name,
	v.status, COALESCE(v.active_deployment_id::text,''), v.last_activity_at, v.created_at
	FROM vehicles v
	JOIN stations hs ON hs.id = v.home_station_id
	JOIN stations cs ON cs.id = v.current_station_id`

func scanVehicle(row pgx.Row, v *domain.Vehicle) error {
	return row.Scan(&v.ID, &v.RegistrationNumber, &v.Capacity,
		&v.HomeStationID, &v.HomeStationName, &v.CurrentStationID, &v.CurrentStationName,
		&v.Status, &v.ActiveDeploymentID, &v.LastActivityAt, &v.CreatedAt)
}

func (s *Server) handleListVehicles(w http.ResponseWriter, r *http.Request) {
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	stationID := strings.TrimSpace(r.URL.Query().Get("stationId"))

	q := vehicleSelect
	args := []any{}
	conds := []string{}
	if status != "" {
		args = append(args, status)
		conds = append(conds, `v.status=$`+strconv.Itoa(len(args)))
	}
	if stationID != "" && validUUID(stationID) {
		args = append(args, stationID)
		conds = append(conds, `(v.current_station_id=$`+strconv.Itoa(len(args))+` OR v.home_station_id=$`+strconv.Itoa(len(args))+`)`)
	}
	if len(conds) > 0 {
		q += ` WHERE ` + strings.Join(conds, ` AND `)
	}
	q += ` ORDER BY v.registration_number ASC`

	rows, err := s.pool.Query(r.Context(), q, args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	vehicles := []domain.Vehicle{}
	for rows.Next() {
		var v domain.Vehicle
		if err := scanVehicle(rows, &v); err != nil {
			httpx.Error(w, err)
			return
		}
		vehicles = append(vehicles, v)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"vehicles": vehicles})
}

type updateVehicleStatusRequest struct {
	Status string `json:"status"`
}

func (s *Server) handleUpdateVehicleStatus(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid vehicle id"))
		return
	}
	var req updateVehicleStatusRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	newStatus := domain.VehicleStatus(req.Status)
	if !validManualVehicleStatus(newStatus) {
		httpx.Error(w, httpx.BadRequest("status must be one of AT_HOME_STATION, BOARDING, FULL, IN_TRANSIT, OUT_OF_SERVICE"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var oldStatus string
	var activeDeployment string
	err = tx.QueryRow(r.Context(),
		`SELECT status, COALESCE(active_deployment_id::text,'') FROM vehicles WHERE id=$1 FOR UPDATE`, id).
		Scan(&oldStatus, &activeDeployment)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("vehicle not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if activeDeployment != "" && newStatus != domain.VehicleOutOfService {
		httpx.Error(w, httpx.Conflict("vehicle has an active deployment; manage it through the deployment flow"))
		return
	}

	_, err = tx.Exec(r.Context(),
		`UPDATE vehicles SET status=$1, last_activity_at=now() WHERE id=$2`, newStatus, id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	_, err = tx.Exec(r.Context(),
		`INSERT INTO bus_events (vehicle_id, event_type, from_status, to_status, actor_id, notes)
		 VALUES ($1,'STATUS_CHANGE',$2,$3,$4,'Manual status update by coordinator')`,
		id, oldStatus, newStatus, u.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "vehicle.status_change", "vehicle", id, map[string]any{"from": oldStatus, "to": newStatus})

	rows, err := s.pool.Query(r.Context(), vehicleSelect+` WHERE v.id=$1`, id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()
	var v domain.Vehicle
	if rows.Next() {
		if err := scanVehicle(rows, &v); err != nil {
			httpx.Error(w, err)
			return
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"vehicle": v})
}

func validManualVehicleStatus(s domain.VehicleStatus) bool {
	switch s {
	case domain.VehicleAtHome, domain.VehicleBoarding, domain.VehicleFull, domain.VehicleInTransit, domain.VehicleOutOfService:
		return true
	}
	return false
}

func (s *Server) handleFleetOverview(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), vehicleSelect+` ORDER BY v.registration_number ASC`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	vehicles := []domain.Vehicle{}
	totals := map[string]int{"total": 0, "available": 0, "inTransit": 0, "outOfService": 0, "deployed": 0, "boarding": 0}
	for rows.Next() {
		var v domain.Vehicle
		if err := scanVehicle(rows, &v); err != nil {
			httpx.Error(w, err)
			return
		}
		vehicles = append(vehicles, v)
		totals["total"]++
		switch v.Status {
		case domain.VehicleAtHome:
			if v.ActiveDeploymentID == "" {
				totals["available"]++
			}
		case domain.VehicleBoarding, domain.VehicleFull:
			if v.ActiveDeploymentID == "" {
				totals["available"]++
			}
			if v.Status == domain.VehicleBoarding {
				totals["boarding"]++
			}
		case domain.VehicleInTransit:
			totals["inTransit"]++
		case domain.VehicleOutOfService:
			totals["outOfService"]++
		case domain.VehicleTemporarilyDeployed, domain.VehicleReturningHome:
			totals["deployed"]++
		}
	}

	var pendingDeployments int
	if err := s.pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM deployments WHERE status='PROPOSED'`).Scan(&pendingDeployments); err != nil {
		httpx.Error(w, err)
		return
	}
	var activeDeployments int
	if err := s.pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM deployments WHERE status IN ('APPROVED','DISPATCHED','SERVING','RETURNING')`).Scan(&activeDeployments); err != nil {
		httpx.Error(w, err)
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"totals":             totals,
		"vehicles":           vehicles,
		"pendingDeployments": pendingDeployments,
		"activeDeployments":  activeDeployments,
	})
}
