package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
)

const deploymentSelect = `SELECT d.id, d.vehicle_id, v.registration_number,
	d.from_station_id, fs.name, d.to_station_id, ts.name,
	d.status, d.reason, d.proposed_by, COALESCE(d.approved_by::text,''),
	d.dispatched_at, d.arrived_at, d.returning_at, d.completed_at, d.created_at, d.updated_at
	FROM deployments d
	JOIN vehicles v ON v.id=d.vehicle_id
	JOIN stations fs ON fs.id=d.from_station_id
	JOIN stations ts ON ts.id=d.to_station_id`

func scanDeployment(row pgx.Row, d *domain.Deployment) error {
	return row.Scan(&d.ID, &d.VehicleID, &d.VehicleReg,
		&d.FromStationID, &d.FromName, &d.ToStationID, &d.ToName,
		&d.Status, &d.Reason, &d.ProposedBy, &d.ApprovedBy,
		&d.DispatchedAt, &d.ArrivedAt, &d.ReturningAt, &d.CompletedAt, &d.CreatedAt, &d.UpdatedAt)
}

func (s *Server) loadDeployment(ctx context.Context, id string) (domain.Deployment, error) {
	var d domain.Deployment
	err := scanDeployment(s.pool.QueryRow(ctx, deploymentSelect+` WHERE d.id=$1`, id), &d)
	return d, err
}

func (s *Server) handleListDeployments(w http.ResponseWriter, r *http.Request) {
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	vehicleID := strings.TrimSpace(r.URL.Query().Get("vehicleId"))
	limit := queryInt(r, "limit", 200, 1, 500)
	offset := queryInt(r, "offset", 0, 0, 1_000_000)

	q := deploymentSelect
	args := []any{}
	conds := []string{}
	if status != "" {
		args = append(args, status)
		conds = append(conds, `d.status=$`+strconv.Itoa(len(args)))
	}
	if vehicleID != "" && validUUID(vehicleID) {
		args = append(args, vehicleID)
		conds = append(conds, `d.vehicle_id=$`+strconv.Itoa(len(args)))
	}
	if len(conds) > 0 {
		q += ` WHERE ` + strings.Join(conds, ` AND `)
	}
	args = append(args, limit, offset)
	q += ` ORDER BY d.created_at DESC LIMIT $` + strconv.Itoa(len(args)-1) +
		` OFFSET $` + strconv.Itoa(len(args))

	rows, err := s.pool.Query(r.Context(), q, args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	items := []domain.Deployment{}
	for rows.Next() {
		var d domain.Deployment
		if err := scanDeployment(rows, &d); err != nil {
			httpx.Error(w, err)
			return
		}
		items = append(items, d)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"deployments": items,
		"limit":       limit,
		"offset":      offset,
		"hasMore":     len(items) == limit,
	})
}

func (s *Server) handleGetDeployment(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid deployment id"))
		return
	}
	d, err := s.loadDeployment(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("deployment not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	rows, err := s.pool.Query(r.Context(),
		`SELECT id, deployment_id, event_type, COALESCE(actor_id::text,''), notes, created_at
		 FROM deployment_events WHERE deployment_id=$1 ORDER BY created_at ASC`, id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	type event struct {
		ID           string `json:"id"`
		DeploymentID string `json:"deploymentId"`
		EventType    string `json:"eventType"`
		ActorID      string `json:"actorId,omitempty"`
		Notes        string `json:"notes"`
		CreatedAt    any    `json:"createdAt"`
	}
	events := []event{}
	for rows.Next() {
		var e event
		if err := rows.Scan(&e.ID, &e.DeploymentID, &e.EventType, &e.ActorID, &e.Notes, &e.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		events = append(events, e)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"deployment": d, "events": events})
}

type createDeploymentRequest struct {
	VehicleID   string `json:"vehicleId"`
	ToStationID string `json:"toStationId"`
	Reason      string `json:"reason"`
}

func (s *Server) handleCreateDeployment(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req createDeploymentRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if !validUUID(req.VehicleID) || !validUUID(req.ToStationID) {
		httpx.Error(w, httpx.BadRequest("valid vehicleId and toStationId are required"))
		return
	}
	if len(strings.TrimSpace(req.Reason)) < 3 {
		httpx.Error(w, httpx.BadRequest("a reason is required so the transfer is explainable"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var currentStation, status, activeDep string
	err = tx.QueryRow(r.Context(),
		`SELECT current_station_id, status, COALESCE(active_deployment_id::text,'')
		 FROM vehicles WHERE id=$1 FOR UPDATE`, req.VehicleID).
		Scan(&currentStation, &status, &activeDep)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("vehicle not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if activeDep != "" {
		httpx.Error(w, httpx.Conflict("vehicle already has an active deployment"))
		return
	}
	if status == string(domain.VehicleOutOfService) {
		httpx.Error(w, httpx.Conflict("vehicle is out of service"))
		return
	}
	if req.ToStationID == currentStation {
		httpx.Error(w, httpx.BadRequest("destination is the vehicle's current station"))
		return
	}
	var destExists bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM stations WHERE id=$1 AND active=TRUE)`, req.ToStationID).Scan(&destExists); err != nil {
		httpx.Error(w, err)
		return
	}
	if !destExists {
		httpx.Error(w, httpx.BadRequest("destination station not found"))
		return
	}
	// Block duplicate PROPOSED deployments for the same vehicle.
	var proposedExists bool
	if err := tx.QueryRow(r.Context(),
		`SELECT EXISTS(SELECT 1 FROM deployments WHERE vehicle_id=$1 AND status='PROPOSED')`, req.VehicleID).Scan(&proposedExists); err != nil {
		httpx.Error(w, err)
		return
	}
	if proposedExists {
		httpx.Error(w, httpx.Conflict("vehicle already has a pending proposal"))
		return
	}

	var depID string
	err = tx.QueryRow(r.Context(),
		`INSERT INTO deployments (vehicle_id, from_station_id, to_station_id, status, reason, proposed_by)
		 VALUES ($1,$2,$3,'PROPOSED',$4,$5) RETURNING id`,
		req.VehicleID, currentStation, req.ToStationID, strings.TrimSpace(req.Reason), u.ID).Scan(&depID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO deployment_events (deployment_id, event_type, actor_id, notes)
		 VALUES ($1,'PROPOSED',$2,'Transfer proposed by coordinator')`, depID, u.ID); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "deployment.propose", "deployment", depID, map[string]any{"vehicleId": req.VehicleID, "to": req.ToStationID})

	d, err := s.loadDeployment(r.Context(), depID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"deployment": d})
}

func (s *Server) handleDeploymentAction(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	rawAction := strings.ToUpper(r.PathValue("action"))
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid deployment id"))
		return
	}

	action, ok := parseDeploymentAction(rawAction)
	if !ok {
		httpx.Error(w, httpx.BadRequest("unknown deployment action: "+rawAction))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var dep domain.Deployment
	err = tx.QueryRow(r.Context(),
		`SELECT id, vehicle_id, from_station_id, to_station_id, status, reason, proposed_by FROM deployments WHERE id=$1 FOR UPDATE`, id).
		Scan(&dep.ID, &dep.VehicleID, &dep.FromStationID, &dep.ToStationID, &dep.Status, &dep.Reason, &dep.ProposedBy)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("deployment not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	next, terr := domain.NextDeploymentStatus(dep.Status, action)
	if terr != nil {
		httpx.Error(w, httpx.Conflict(terr.Error()))
		return
	}

	// Side effects per action, always within the transaction.
	switch action {
	case domain.ActionApprove:
		if _, err := tx.Exec(r.Context(),
			`UPDATE deployments SET status=$1, approved_by=$2, updated_at=now() WHERE id=$3`,
			next, u.ID, id); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE vehicles SET active_deployment_id=$1 WHERE id=$2`, id, dep.VehicleID); err != nil {
			httpx.Error(w, err)
			return
		}
	case domain.ActionReject, domain.ActionCancel:
		if _, err := tx.Exec(r.Context(),
			`UPDATE deployments SET status=$1, updated_at=now() WHERE id=$2`, next, id); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE vehicles SET active_deployment_id=NULL WHERE id=$1 AND active_deployment_id=$2`,
			dep.VehicleID, id); err != nil {
			httpx.Error(w, err)
			return
		}
	case domain.ActionDispatch:
		var status string
		var activeDep string
		if err := tx.QueryRow(r.Context(),
			`SELECT status, COALESCE(active_deployment_id::text,'') FROM vehicles WHERE id=$1 FOR UPDATE`,
			dep.VehicleID).Scan(&status, &activeDep); err != nil {
			httpx.Error(w, err)
			return
		}
		if status == string(domain.VehicleOutOfService) {
			httpx.Error(w, httpx.Conflict("vehicle is out of service and cannot be dispatched"))
			return
		}
		if activeDep != "" && activeDep != id {
			httpx.Error(w, httpx.Conflict("vehicle is assigned to another deployment"))
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE deployments SET status=$1, dispatched_at=now(), updated_at=now() WHERE id=$2`, next, id); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE vehicles SET status='TEMPORARILY_DEPLOYED', active_deployment_id=$1, last_activity_at=now() WHERE id=$2`,
			id, dep.VehicleID); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`INSERT INTO bus_events (vehicle_id, event_type, from_status, to_status, actor_id, notes)
			 VALUES ($1,'DEPLOYMENT_DISPATCH',$2,'TEMPORARILY_DEPLOYED',$3,'Bus dispatched to temporary station')`,
			dep.VehicleID, status, u.ID); err != nil {
			httpx.Error(w, err)
			return
		}
	case domain.ActionServe:
		if _, err := tx.Exec(r.Context(),
			`UPDATE deployments SET status=$1, arrived_at=now(), updated_at=now() WHERE id=$2`, next, id); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE vehicles SET current_station_id=$1, status='TEMPORARILY_DEPLOYED', last_activity_at=now() WHERE id=$2`,
			dep.ToStationID, dep.VehicleID); err != nil {
			httpx.Error(w, err)
			return
		}
	case domain.ActionReturn:
		if _, err := tx.Exec(r.Context(),
			`UPDATE deployments SET status=$1, returning_at=now(), updated_at=now() WHERE id=$2`, next, id); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE vehicles SET status='RETURNING_HOME', last_activity_at=now() WHERE id=$1`, dep.VehicleID); err != nil {
			httpx.Error(w, err)
			return
		}
	case domain.ActionComplete:
		if _, err := tx.Exec(r.Context(),
			`UPDATE deployments SET status=$1, completed_at=now(), updated_at=now() WHERE id=$2`, next, id); err != nil {
			httpx.Error(w, err)
			return
		}
		// Return to home station without ever overwriting home_station_id.
		if _, err := tx.Exec(r.Context(),
			`UPDATE vehicles
			 SET current_station_id = home_station_id, status='AT_HOME_STATION',
			     active_deployment_id=NULL, last_activity_at=now()
			 WHERE id=$1`, dep.VehicleID); err != nil {
			httpx.Error(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`INSERT INTO bus_events (vehicle_id, event_type, from_status, to_status, actor_id, notes)
			 VALUES ($1,'RETURNED_HOME','RETURNING_HOME','AT_HOME_STATION',$2,'Bus returned to home station')`,
			dep.VehicleID, u.ID); err != nil {
			httpx.Error(w, err)
			return
		}
	}

	if _, err := tx.Exec(r.Context(),
		`INSERT INTO deployment_events (deployment_id, event_type, actor_id, notes) VALUES ($1,$2,$3,$4)`,
		id, string(action), u.ID, "Deployment moved to "+string(next)); err != nil {
		httpx.Error(w, err)
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		// Unique violation on active deployment index is surfaced as a conflict.
		httpx.Error(w, httpx.Conflict("could not apply deployment transition: "+err.Error()))
		return
	}

	s.audit(r.Context(), u.ID, "deployment."+strings.ToLower(string(action)), "deployment", id, map[string]any{"status": string(next)})

	d, err := s.loadDeployment(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"deployment": d})
}

func parseDeploymentAction(raw string) (domain.DeploymentAction, bool) {
	switch raw {
	case "APPROVE":
		return domain.ActionApprove, true
	case "REJECT":
		return domain.ActionReject, true
	case "DISPATCH":
		return domain.ActionDispatch, true
	case "SERVE":
		return domain.ActionServe, true
	case "RETURN":
		return domain.ActionReturn, true
	case "COMPLETE":
		return domain.ActionComplete, true
	case "CANCEL":
		return domain.ActionCancel, true
	}
	return "", false
}
