package api

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
)

// OperatorAssignment is the bus/station an operator is checked in against.
type OperatorAssignment struct {
	VehicleID    string `json:"vehicleId"`
	StationID    string `json:"stationId"`
	VehicleLabel string `json:"vehicleLabel"`
	StationName  string `json:"stationName"`
	UpdatedAt    any    `json:"updatedAt"`
}

const assignmentSelect = `SELECT oa.vehicle_id, oa.station_id,
	v.registration_number || ' (' || v.capacity || ' seats)', st.name, oa.updated_at
	FROM operator_assignments oa
	JOIN vehicles v ON v.id = oa.vehicle_id
	JOIN stations st ON st.id = oa.station_id`

func scanAssignment(row pgx.Row, a *OperatorAssignment) error {
	return row.Scan(&a.VehicleID, &a.StationID, &a.VehicleLabel, &a.StationName, &a.UpdatedAt)
}

func (s *Server) handleGetOperatorAssignment(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	// Admins may inspect another operator's assignment via ?operatorId.
	operatorID := u.ID
	if u.Role == domain.RoleAdmin {
		if q := r.URL.Query().Get("operatorId"); q != "" && validUUID(q) {
			operatorID = q
		}
	}

	var a OperatorAssignment
	err := scanAssignment(s.pool.QueryRow(r.Context(), assignmentSelect+` WHERE oa.operator_id=$1`, operatorID), &a)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.JSON(w, http.StatusOK, map[string]any{"assignment": nil})
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"assignment": a})
}

type assignOperatorRequest struct {
	VehicleID string `json:"vehicleId"`
	StationID string `json:"stationId"`
}

func (s *Server) handleSetOperatorAssignment(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req assignOperatorRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if !validUUID(req.VehicleID) || !validUUID(req.StationID) {
		httpx.Error(w, httpx.BadRequest("valid vehicleId and stationId are required"))
		return
	}

	var vehicleStatus domain.VehicleStatus
	err := s.pool.QueryRow(r.Context(), `SELECT status FROM vehicles WHERE id=$1`, req.VehicleID).Scan(&vehicleStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("vehicle not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if vehicleStatus == domain.VehicleOutOfService {
		httpx.Error(w, httpx.Conflict("vehicle is out of service"))
		return
	}
	var stationActive bool
	err = s.pool.QueryRow(r.Context(), `SELECT active FROM stations WHERE id=$1`, req.StationID).Scan(&stationActive)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("station not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if !stationActive {
		httpx.Error(w, httpx.Conflict("station is inactive"))
		return
	}

	_, err = s.pool.Exec(r.Context(),
		`INSERT INTO operator_assignments (operator_id, vehicle_id, station_id)
		 VALUES ($1,$2,$3)
		 ON CONFLICT (operator_id)
		 DO UPDATE SET vehicle_id=EXCLUDED.vehicle_id, station_id=EXCLUDED.station_id, updated_at=now()`,
		u.ID, req.VehicleID, req.StationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}

	var a OperatorAssignment
	if err := scanAssignment(s.pool.QueryRow(r.Context(), assignmentSelect+` WHERE oa.operator_id=$1`, u.ID), &a); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "operator.assign", "vehicle", req.VehicleID, map[string]any{
		"stationId": req.StationID,
	})
	httpx.JSON(w, http.StatusOK, map[string]any{"assignment": a})
}

func (s *Server) handleClearOperatorAssignment(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if _, err := s.pool.Exec(r.Context(), `DELETE FROM operator_assignments WHERE operator_id=$1`, u.ID); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "operator.unassign", "user", u.ID, nil)
	httpx.JSON(w, http.StatusOK, map[string]any{"assignment": nil})
}
