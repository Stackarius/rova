package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
)

func (s *Server) handleListQueueObservations(w http.ResponseWriter, r *http.Request) {
	limit := queryInt(r, "limit", 50, 1, 200)
	stationID := r.URL.Query().Get("stationId")

	args := []any{}
	where := ""
	if stationID != "" {
		if !validUUID(stationID) {
			httpx.Error(w, httpx.BadRequest("invalid stationId"))
			return
		}
		where = " WHERE q.station_id=$1"
		args = append(args, stationID)
	}
	args = append(args, limit)
	q := `SELECT q.id, q.station_id, st.name, q.queue_size, q.source, COALESCE(q.reporter_id::text,''),
	             q.verification_status, q.notes, q.observed_at, q.created_at
	      FROM queue_observations q JOIN stations st ON st.id = q.station_id` + where +
		` ORDER BY q.observed_at DESC LIMIT $` + itoa(len(args))

	rows, err := s.pool.Query(r.Context(), q, args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	now := time.Now()
	obs := []domain.QueueObservation{}
	for rows.Next() {
		var o domain.QueueObservation
		if err := rows.Scan(&o.ID, &o.StationID, &o.StationName, &o.QueueSize, &o.Source, &o.ReporterID,
			&o.VerificationStatus, &o.Notes, &o.ObservedAt, &o.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		age := now.Sub(o.ObservedAt)
		o.AgeMinutes = int(age.Minutes())
		o.Freshness = domain.Freshness(age)
		o.IsDemo = strings.Contains(strings.ToUpper(o.Notes), "DEMO")
		obs = append(obs, o)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"observations": obs})
}

type createObservationRequest struct {
	StationID string `json:"stationId"`
	QueueSize int    `json:"queueSize"`
	Notes     string `json:"notes"`
}

func (s *Server) handleCreateQueueObservation(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req createObservationRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if !validUUID(req.StationID) {
		httpx.Error(w, httpx.BadRequest("valid stationId is required"))
		return
	}
	if req.QueueSize < 0 || req.QueueSize > 100000 {
		httpx.Error(w, httpx.BadRequest("queueSize must be between 0 and 100000"))
		return
	}

	source := string(u.Role)
	verification := "UNVERIFIED"
	// A student is a single unverified data point; staff on the ground are
	// treated as verified sources (see DEMO_RUNBOOK Part D).
	if u.Role == domain.RoleOperator || u.Role == domain.RoleCoordinator || u.Role == domain.RoleAdmin {
		verification = "VERIFIED"
	}

	var o domain.QueueObservation
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO queue_observations (station_id, queue_size, source, reporter_id, verification_status, notes)
		 VALUES ($1,$2,$3,$4,$5,$6)
		 RETURNING id, station_id, queue_size, source, reporter_id::text, verification_status, notes, observed_at, created_at`,
		req.StationID, req.QueueSize, source, u.ID, verification, req.Notes).
		Scan(&o.ID, &o.StationID, &o.QueueSize, &o.Source, &o.ReporterID, &o.VerificationStatus, &o.Notes, &o.ObservedAt, &o.CreatedAt)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	o.Freshness = domain.Freshness(0)
	o.AgeMinutes = 0
	s.audit(r.Context(), u.ID, "queue.observe", "station", o.StationID, map[string]any{"queueSize": o.QueueSize})
	httpx.JSON(w, http.StatusCreated, map[string]any{"observation": o})
}

type verifyObservationRequest struct {
	Status string `json:"status"`
}

// handleVerifyQueueObservation lets a coordinator vouch for (or dismiss) a
// rider-submitted queue report after checking it against reality.
func (s *Server) handleVerifyQueueObservation(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid observation id"))
		return
	}
	var req verifyObservationRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	status := strings.ToUpper(strings.TrimSpace(req.Status))
	if status != "VERIFIED" && status != "REJECTED" {
		httpx.Error(w, httpx.BadRequest("status must be VERIFIED or REJECTED"))
		return
	}

	var o domain.QueueObservation
	err := s.pool.QueryRow(r.Context(),
		`UPDATE queue_observations SET verification_status=$1 WHERE id=$2
		 RETURNING id, station_id, queue_size, source, COALESCE(reporter_id::text,''),
		           verification_status, notes, observed_at, created_at`, status, id).
		Scan(&o.ID, &o.StationID, &o.QueueSize, &o.Source, &o.ReporterID,
			&o.VerificationStatus, &o.Notes, &o.ObservedAt, &o.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("observation not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "queue.verify", "station", o.StationID, map[string]any{
		"observationId": o.ID, "status": status,
	})
	httpx.JSON(w, http.StatusOK, map[string]any{"observation": o})
}

// handleStationDemand returns per-station demand, availability, and wait estimates.
func (s *Server) handleStationDemand(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT st.id, st.name,
		       COALESCE(lo.queue_size, 0) AS queue_size,
		       COALESCE(EXTRACT(EPOCH FROM (now() - lo.observed_at))/60, 999999)::int AS age_min,
		       (lo.id IS NOT NULL) AS has_obs,
		       COALESCE(av.available, 0) AS available,
		       COALESCE(av.avg_capacity, 0) AS avg_capacity
		FROM stations st
		LEFT JOIN LATERAL (
			SELECT id, queue_size, observed_at FROM queue_observations q
			WHERE q.station_id = st.id ORDER BY q.observed_at DESC LIMIT 1
		) lo ON TRUE
		LEFT JOIN LATERAL (
			SELECT COUNT(*) AS available, COALESCE(AVG(capacity),0)::int AS avg_capacity
			FROM vehicles v
			WHERE v.current_station_id = st.id
			  AND v.active_deployment_id IS NULL
			  AND v.status IN ('AT_HOME_STATION','BOARDING','FULL')
		) av ON TRUE
		WHERE st.active = TRUE
		ORDER BY st.name ASC`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	type stationDemandRow struct {
		StationID      string              `json:"stationId"`
		StationName    string              `json:"stationName"`
		QueueSize      int                 `json:"queueSize"`
		AgeMinutes     int                 `json:"ageMinutes"`
		HasObservation bool                `json:"hasObservation"`
		AvailableBuses int                 `json:"availableBuses"`
		AvgCapacity    int                 `json:"avgCapacity"`
		Freshness      string              `json:"freshness"`
		Wait           domain.WaitEstimate `json:"waitEstimate"`
	}
	result := []stationDemandRow{}
	for rows.Next() {
		var row stationDemandRow
		var hasObs bool
		if err := rows.Scan(&row.StationID, &row.StationName, &row.QueueSize, &row.AgeMinutes, &hasObs,
			&row.AvailableBuses, &row.AvgCapacity); err != nil {
			httpx.Error(w, err)
			return
		}
		row.HasObservation = hasObs
		if !hasObs {
			row.Freshness = "NO_DATA"
			row.Wait = domain.WaitEstimate{Available: false, InsufficientTx: true, Confidence: "LOW", Basis: "No queue observation reported"}
		} else {
			row.Freshness = domain.Freshness(time.Duration(row.AgeMinutes) * time.Minute)
			row.Wait = domain.EstimateWait(row.QueueSize, row.AvailableBuses, row.AvgCapacity)
		}
		result = append(result, row)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"stations": result})
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}
