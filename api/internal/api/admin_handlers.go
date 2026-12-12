package api

import (
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
)

func (s *Server) handleAdminListUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT id, name, email, role, COALESCE(student_id,''), created_at
		 FROM users ORDER BY created_at DESC LIMIT 500`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	users := []domain.User{}
	for rows.Next() {
		var u domain.User
		if err := rows.Scan(&u.ID, &u.Name, &u.Email, &u.Role, &u.StudentID, &u.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		users = append(users, u)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"users": users})
}

type updateRoleRequest struct {
	Role string `json:"role"`
}

func (s *Server) handleAdminUpdateRole(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid user id"))
		return
	}
	var req updateRoleRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	newRole := domain.Role(req.Role)
	if !newRole.Valid() {
		httpx.Error(w, httpx.BadRequest("invalid role"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var oldRole string
	if err := tx.QueryRow(r.Context(), `SELECT role FROM users WHERE id=$1 FOR UPDATE`, id).Scan(&oldRole); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			httpx.Error(w, httpx.NotFound("user not found"))
			return
		}
		httpx.Error(w, err)
		return
	}

	if domain.Role(oldRole) == domain.RoleAdmin && newRole != domain.RoleAdmin {
		var adminCount int
		if err := tx.QueryRow(r.Context(), `SELECT COUNT(*) FROM users WHERE role='ADMIN'`).Scan(&adminCount); err != nil {
			httpx.Error(w, err)
			return
		}
		if adminCount <= 1 {
			httpx.Error(w, httpx.Conflict("cannot demote the last remaining admin"))
			return
		}
	}

	if _, err := tx.Exec(r.Context(), `UPDATE users SET role=$1, updated_at=now() WHERE id=$2`, newRole, id); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), actor.ID, "user.role_change", "user", id, map[string]any{"from": oldRole, "to": string(newRole)})
	httpx.JSON(w, http.StatusOK, map[string]any{"id": id, "role": newRole})
}

type createStationRequest struct {
	Name        string `json:"name"`
	Code        string `json:"code"`
	Description string `json:"description"`
	Active      *bool  `json:"active"`
}

func (s *Server) handleAdminCreateStation(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	var req createStationRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Code = strings.ToUpper(strings.TrimSpace(req.Code))
	if req.Name == "" || req.Code == "" {
		httpx.Error(w, httpx.BadRequest("name and code are required"))
		return
	}
	active := true
	if req.Active != nil {
		active = *req.Active
	}

	var st domain.Station
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO stations (name, code, description, active) VALUES ($1,$2,$3,$4)
		 RETURNING id, name, code, description, active, created_at`,
		req.Name, req.Code, req.Description, active).
		Scan(&st.ID, &st.Name, &st.Code, &st.Description, &st.Active, &st.CreatedAt)
	if err != nil {
		httpx.Error(w, httpx.Conflict("could not create station: "+err.Error()))
		return
	}
	s.audit(r.Context(), actor.ID, "station.create", "station", st.ID, map[string]any{"code": st.Code})
	httpx.JSON(w, http.StatusCreated, map[string]any{"station": st})
}

type updateStationRequest struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
	Active      *bool   `json:"active"`
}

func (s *Server) handleAdminUpdateStation(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	var req updateStationRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	var st domain.Station
	err := s.pool.QueryRow(r.Context(),
		`UPDATE stations SET
		   name = COALESCE($1, name),
		   description = COALESCE($2, description),
		   active = COALESCE($3, active)
		 WHERE id=$4
		 RETURNING id, name, code, description, active, created_at`,
		req.Name, req.Description, req.Active, id).
		Scan(&st.ID, &st.Name, &st.Code, &st.Description, &st.Active, &st.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("station not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), actor.ID, "station.update", "station", id, nil)
	httpx.JSON(w, http.StatusOK, map[string]any{"station": st})
}

type createPriceRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	AmountKobo  int64  `json:"amountKobo"`
	Currency    string `json:"currency"`
}

func (s *Server) handleAdminCreatePrice(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	var req createPriceRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		httpx.Error(w, httpx.BadRequest("name is required"))
		return
	}
	if req.AmountKobo <= 0 {
		httpx.Error(w, httpx.BadRequest("amountKobo must be greater than zero"))
		return
	}
	if req.Currency == "" {
		req.Currency = "NGN"
	}
	var p domain.TicketPrice
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO ticket_prices (name, description, amount_kobo, currency) VALUES ($1,$2,$3,$4)
		 RETURNING id, name, description, amount_kobo, currency, active, created_at`,
		req.Name, req.Description, req.AmountKobo, strings.ToUpper(req.Currency)).
		Scan(&p.ID, &p.Name, &p.Description, &p.AmountKobo, &p.Currency, &p.Active, &p.CreatedAt)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), actor.ID, "ticket_price.create", "ticket_price", p.ID, map[string]any{"amountKobo": p.AmountKobo})
	httpx.JSON(w, http.StatusCreated, map[string]any{"ticketPrice": p})
}

type updatePriceRequest struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
	AmountKobo  *int64  `json:"amountKobo"`
	Active      *bool   `json:"active"`
}

func (s *Server) handleAdminUpdatePrice(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid ticket price id"))
		return
	}
	var req updatePriceRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if req.AmountKobo != nil && *req.AmountKobo <= 0 {
		httpx.Error(w, httpx.BadRequest("amountKobo must be greater than zero"))
		return
	}
	var p domain.TicketPrice
	err := s.pool.QueryRow(r.Context(),
		`UPDATE ticket_prices SET
		   name = COALESCE($1, name),
		   description = COALESCE($2, description),
		   amount_kobo = COALESCE($3, amount_kobo),
		   active = COALESCE($4, active)
		 WHERE id=$5
		 RETURNING id, name, description, amount_kobo, currency, active, created_at`,
		req.Name, req.Description, req.AmountKobo, req.Active, id).
		Scan(&p.ID, &p.Name, &p.Description, &p.AmountKobo, &p.Currency, &p.Active, &p.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("ticket price not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), actor.ID, "ticket_price.update", "ticket_price", id, nil)
	httpx.JSON(w, http.StatusOK, map[string]any{"ticketPrice": p})
}

type createVehicleRequest struct {
	RegistrationNumber string `json:"registrationNumber"`
	Capacity           int    `json:"capacity"`
	HomeStationID      string `json:"homeStationId"`
}

func (s *Server) handleAdminCreateVehicle(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	var req createVehicleRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	req.RegistrationNumber = strings.ToUpper(strings.TrimSpace(req.RegistrationNumber))
	if req.RegistrationNumber == "" || req.Capacity <= 0 {
		httpx.Error(w, httpx.BadRequest("registrationNumber and a positive capacity are required"))
		return
	}
	if !validUUID(req.HomeStationID) {
		httpx.Error(w, httpx.BadRequest("valid homeStationId is required"))
		return
	}

	var id string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO vehicles (registration_number, capacity, home_station_id, current_station_id, status)
		 VALUES ($1,$2,$3,$3,'AT_HOME_STATION') RETURNING id`,
		req.RegistrationNumber, req.Capacity, req.HomeStationID).Scan(&id)
	if err != nil {
		httpx.Error(w, httpx.Conflict("could not create vehicle: "+err.Error()))
		return
	}
	s.audit(r.Context(), actor.ID, "vehicle.create", "vehicle", id, map[string]any{"registration": req.RegistrationNumber})
	httpx.JSON(w, http.StatusCreated, map[string]any{"vehicleId": id})
}

type updateVehicleRequest struct {
	Capacity      *int    `json:"capacity"`
	HomeStationID *string `json:"homeStationId"`
}

func (s *Server) handleAdminUpdateVehicle(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid vehicle id"))
		return
	}
	var req updateVehicleRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if req.Capacity != nil && *req.Capacity <= 0 {
		httpx.Error(w, httpx.BadRequest("capacity must be greater than zero"))
		return
	}
	if req.HomeStationID != nil && !validUUID(*req.HomeStationID) {
		httpx.Error(w, httpx.BadRequest("valid homeStationId is required"))
		return
	}
	if req.Capacity == nil && req.HomeStationID == nil {
		httpx.Error(w, httpx.BadRequest("nothing to update"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var oldHome, current, activeDep string
	err = tx.QueryRow(r.Context(),
		`SELECT home_station_id, current_station_id, COALESCE(active_deployment_id::text,'')
		 FROM vehicles WHERE id=$1 FOR UPDATE`, id).Scan(&oldHome, &current, &activeDep)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("vehicle not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	// A bus mid-transfer has its home pinned: it must return before home changes.
	if req.HomeStationID != nil && activeDep != "" {
		httpx.Error(w, httpx.Conflict("vehicle has an active deployment; home station cannot change until it returns"))
		return
	}

	newHome := oldHome
	if req.HomeStationID != nil {
		newHome = *req.HomeStationID
	}
	// Only move the current station if the bus was sitting at its old home;
	// otherwise a deployed/boarding bus would be teleported.
	newCurrent := current
	if req.HomeStationID != nil && current == oldHome {
		newCurrent = newHome
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE vehicles SET capacity=COALESCE($1, capacity), home_station_id=$2,
		     current_station_id=$3, last_activity_at=now()
		 WHERE id=$4`, req.Capacity, newHome, newCurrent, id); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}

	s.audit(r.Context(), actor.ID, "vehicle.update", "vehicle", id, map[string]any{
		"homeStationId": newHome, "capacity": req.Capacity,
	})

	var v domain.Vehicle
	rows, err := s.pool.Query(r.Context(), vehicleSelect+` WHERE v.id=$1`, id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()
	if rows.Next() {
		if err := scanVehicle(rows, &v); err != nil {
			httpx.Error(w, err)
			return
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"vehicle": v})
}

func (s *Server) handleAdminAuditLogs(w http.ResponseWriter, r *http.Request) {
	limit := queryInt(r, "limit", 100, 1, 500)
	offset := queryInt(r, "offset", 0, 0, 1_000_000)
	action := strings.TrimSpace(r.URL.Query().Get("action"))

	where := ""
	args := []any{}
	if action != "" {
		args = append(args, action+"%")
		where = ` WHERE a.action LIKE $1`
	}
	args = append(args, limit, offset)
	rows, err := s.pool.Query(r.Context(),
		`SELECT a.id, COALESCE(a.actor_id::text,''), COALESCE(u.name,'system'), a.action,
		        a.entity_type, a.entity_id, a.metadata, a.created_at
		 FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id`+where+`
		 ORDER BY a.created_at DESC LIMIT $`+itoa(len(args)-1)+` OFFSET $`+itoa(len(args)), args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	type auditRow struct {
		ID        string         `json:"id"`
		ActorID   string         `json:"actorId,omitempty"`
		ActorName string         `json:"actorName"`
		Action    string         `json:"action"`
		Entity    string         `json:"entityType"`
		EntityID  string         `json:"entityId"`
		Metadata  map[string]any `json:"metadata"`
		CreatedAt any            `json:"createdAt"`
	}
	logs := []auditRow{}
	for rows.Next() {
		var a auditRow
		var meta map[string]any
		if err := rows.Scan(&a.ID, &a.ActorID, &a.ActorName, &a.Action, &a.Entity, &a.EntityID, &meta, &a.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		if meta == nil {
			meta = map[string]any{}
		}
		a.Metadata = meta
		logs = append(logs, a)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"auditLogs": logs,
		"limit":     limit,
		"offset":    offset,
		"hasMore":   len(logs) == limit,
	})
}

func (s *Server) handleAdminStats(w http.ResponseWriter, r *http.Request) {
	stats := map[string]int{}
	queries := map[string]string{
		"users":       `SELECT COUNT(*) FROM users`,
		"students":    `SELECT COUNT(*) FROM users WHERE role='STUDENT'`,
		"tickets":     `SELECT COUNT(*) FROM tickets`,
		"redeemed":    `SELECT COUNT(*) FROM tickets WHERE status='REDEEMED'`,
		"payments":    `SELECT COUNT(*) FROM payments WHERE status='SUCCESSFUL'`,
		"stations":    `SELECT COUNT(*) FROM stations WHERE active=TRUE`,
		"vehicles":    `SELECT COUNT(*) FROM vehicles`,
		"deployments": `SELECT COUNT(*) FROM deployments`,
	}
	for k, q := range queries {
		var n int
		if err := s.pool.QueryRow(r.Context(), q).Scan(&n); err != nil {
			httpx.Error(w, err)
			return
		}
		stats[k] = n
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"stats": stats})
}
