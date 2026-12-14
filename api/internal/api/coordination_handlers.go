package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/coordination"
	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

// Coordination intelligence: evaluates existing operational data and stores
// explainable recommendations for coordinators. It is strictly advisory - no
// vehicle, deployment, provider or queue record is ever changed here.

const coordinationEvaluationInterval = 30 * time.Second

func coordinationThresholds() coordination.Thresholds {
	return coordination.DefaultThresholds().WithEnv(os.Getenv)
}

// ensureCoordinationEvaluated re-runs the engine at most once per interval.
// The throttle is in-process, matching the existing in-memory rate limiter and
// single-instance deployment model.
func (s *Server) ensureCoordinationEvaluated(ctx context.Context) {
	s.coordinationMu.Lock()
	if !s.coordinationLast.IsZero() && time.Since(s.coordinationLast) < coordinationEvaluationInterval {
		s.coordinationMu.Unlock()
		return
	}
	s.coordinationLast = time.Now()
	s.coordinationMu.Unlock()

	if err := s.evaluateCoordination(ctx); err != nil {
		log.Printf("coordination evaluation: %v", err)
	}
}

// evaluateCoordination loads one consistent snapshot, runs the pure engine and
// persists the results with deduplication and expiry.
func (s *Server) evaluateCoordination(ctx context.Context) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	now := time.Now()
	in, err := loadCoordinationInput(ctx, tx, now)
	if err != nil {
		return err
	}
	th := coordinationThresholds()
	candidates := coordination.Evaluate(in, th)
	if err := persistCoordination(ctx, tx, candidates, now, th); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func loadCoordinationInput(ctx context.Context, tx pgx.Tx, now time.Time) (coordination.Input, error) {
	in := coordination.Input{Now: now}

	rows, err := tx.Query(ctx, `
		SELECT st.id, st.name,
		       COALESCE(lo.queue_size, 0), (lo.id IS NOT NULL), lo.observed_at,
		       COALESCE(lo.source, ''), COALESCE(lo.verification_status = 'VERIFIED', FALSE),
		       COALESCE(po.queue_size, 0), (po.id IS NOT NULL),
		       COALESCE(oc.n, 0), COALESCE(oc.max_sort, 0)::int,
		       COALESCE(bl.n, 0), COALESCE(j15.n, 0), COALESCE(jp15.n, 0), COALESCE(ho.n, 0),
		       COALESCE(av.available, 0), COALESCE(av.avg_capacity, 0)
		FROM stations st
		LEFT JOIN LATERAL (
			SELECT id, queue_size, observed_at, source, verification_status
			FROM queue_observations q WHERE q.station_id = st.id
			ORDER BY q.observed_at DESC LIMIT 1
		) lo ON TRUE
		LEFT JOIN LATERAL (
			SELECT id, queue_size FROM queue_observations q
			WHERE q.station_id = st.id ORDER BY q.observed_at DESC OFFSET 1 LIMIT 1
		) po ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n, COALESCE(max(sort_key), 0) AS max_sort
			FROM queue_check_ins qc WHERE qc.station_id = st.id AND qc.status='ACTIVE'
		) oc ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_position_events e
			WHERE e.station_id = st.id AND e.event_type='BOARDED' AND e.created_at >= now() - interval '1 hour'
		) bl ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_position_events e
			WHERE e.station_id = st.id AND e.event_type='JOINED' AND e.created_at >= now() - interval '15 minutes'
		) j15 ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_position_events e
			WHERE e.station_id = st.id AND e.event_type='JOINED'
			  AND e.created_at >= now() - interval '30 minutes' AND e.created_at < now() - interval '15 minutes'
		) jp15 ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_observations q
			WHERE q.station_id = st.id AND q.observed_at >= now() - interval '1 hour'
		) ho ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS available, COALESCE(AVG(capacity), 0)::int AS avg_capacity
			FROM vehicles v
			WHERE v.current_station_id = st.id AND v.active_deployment_id IS NULL
			  AND v.status IN ('AT_HOME_STATION','BOARDING','FULL')
		) av ON TRUE
		WHERE st.active = TRUE
		ORDER BY st.name ASC`)
	if err != nil {
		return in, err
	}
	for rows.Next() {
		var st coordination.StationInput
		if err := rows.Scan(&st.ID, &st.Name, &st.QueueSize, &st.HasObservation, &st.ObservedAt,
			&st.ObservationSource, &st.ObservationVerified, &st.PreviousQueueSize, &st.HasPreviousObservation,
			&st.ActiveCheckIns, &st.MaxSortKey, &st.BoardingsLastHour, &st.JoinsLast15, &st.JoinsPrev15,
			&st.ObservationsLastHour, &st.AvailableVehicles, &st.AvgCapacity); err != nil {
			rows.Close()
			return in, err
		}
		in.Stations = append(in.Stations, st)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return in, err
	}

	svcRows, err := tx.Query(ctx, `
		SELECT ts.id, ts.name, ts.provider_id, tp.name, tp.is_demo,
		       ts.origin_station_id, ts.destination_station_id, COALESCE(ts.route_id::text, ''), ts.category,
		       ts.service_status, ts.vehicles_available, ts.capacity, ts.status_updated_at
		FROM transport_services ts
		JOIN transport_providers tp ON tp.id = ts.provider_id
		WHERE ts.active AND tp.active
		ORDER BY tp.name ASC, ts.name ASC`)
	if err != nil {
		return in, err
	}
	for svcRows.Next() {
		var svc coordination.ServiceInput
		if err := svcRows.Scan(&svc.ID, &svc.Name, &svc.ProviderID, &svc.ProviderName, &svc.ProviderDemo,
			&svc.OriginStationID, &svc.DestinationStationID, &svc.RouteID, &svc.Category,
			&svc.ReportedStatus, &svc.VehiclesAvailable, &svc.Capacity, &svc.StatusUpdatedAt); err != nil {
			svcRows.Close()
			return in, err
		}
		svc.Availability, svc.Freshness = domain.DeriveAvailability(
			true, svc.ReportedStatus, svc.VehiclesAvailable, svc.StatusUpdatedAt, now)
		in.Services = append(in.Services, svc)
	}
	svcRows.Close()
	if err := svcRows.Err(); err != nil {
		return in, err
	}

	routeRows, err := tx.Query(ctx, `SELECT id, name, origin_station_id, destination_station_id FROM routes WHERE active ORDER BY name ASC`)
	if err != nil {
		return in, err
	}
	for routeRows.Next() {
		var rt coordination.RouteInput
		if err := routeRows.Scan(&rt.ID, &rt.Name, &rt.OriginStationID, &rt.DestinationStationID); err != nil {
			routeRows.Close()
			return in, err
		}
		in.Routes = append(in.Routes, rt)
	}
	routeRows.Close()
	if err := routeRows.Err(); err != nil {
		return in, err
	}

	histRows, err := tx.Query(ctx, `
		SELECT entity_id, COALESCE(metadata->>'serviceStatus', ''), created_at
		FROM audit_logs
		WHERE action='transport.service.status' AND entity_type='transport_service'
		  AND created_at >= now() - interval '24 hours'
		ORDER BY created_at ASC`)
	if err != nil {
		return in, err
	}
	for histRows.Next() {
		var change coordination.StatusChange
		if err := histRows.Scan(&change.ServiceID, &change.Status, &change.At); err != nil {
			histRows.Close()
			return in, err
		}
		if change.Status != "" {
			in.StatusChanges = append(in.StatusChanges, change)
		}
	}
	histRows.Close()
	if err := histRows.Err(); err != nil {
		return in, err
	}

	// Managed fleet only: independent provider vehicles live in the provider
	// catalogue, not in the vehicles table, so they can never enter allocation.
	vRows, err := tx.Query(ctx,
		`SELECT id, registration_number, capacity, current_station_id, status, (active_deployment_id IS NOT NULL) FROM vehicles`)
	if err != nil {
		return in, err
	}
	fleet := []domain.AllocVehicle{}
	for vRows.Next() {
		var v domain.AllocVehicle
		if err := vRows.Scan(&v.ID, &v.RegistrationNumber, &v.Capacity, &v.StationID, &v.Status, &v.HasActiveDeployment); err != nil {
			vRows.Close()
			return in, err
		}
		fleet = append(fleet, v)
	}
	vRows.Close()
	if err := vRows.Err(); err != nil {
		return in, err
	}
	demands := make([]domain.StationDemand, 0, len(in.Stations))
	for _, st := range in.Stations {
		demands = append(demands, domain.StationDemand{
			StationID:      st.ID,
			StationName:    st.Name,
			QueueSize:      st.QueueSize,
			AgeMinutes:     coordinationObservationAge(now, st.ObservedAt),
			HasObservation: st.HasObservation,
		})
	}
	in.Allocations = domain.GenerateRecommendations(demands, fleet)

	return in, nil
}

func coordinationObservationAge(now time.Time, at *time.Time) int {
	if at == nil {
		return 999999
	}
	mins := int(now.Sub(*at).Minutes())
	if mins < 0 {
		return 0
	}
	return mins
}

// persistCoordination upserts candidates, expires issues that no longer apply
// and respects the dismissed/expired cooldowns.
func persistCoordination(ctx context.Context, tx pgx.Tx, candidates []coordination.Candidate, now time.Time, th coordination.Thresholds) error {
	keys := make([]string, 0, len(candidates))
	for _, cand := range candidates {
		keys = append(keys, cand.DedupeKey)
	}

	// Expire rows that are past their TTL or no longer supported by evidence.
	var err error
	if len(keys) == 0 {
		_, err = tx.Exec(ctx, `UPDATE coordination_recommendations
			SET status='EXPIRED', resolved_at=now(), updated_at=now()
			WHERE status='OPEN'`)
	} else {
		_, err = tx.Exec(ctx, `UPDATE coordination_recommendations
			SET status='EXPIRED', resolved_at=now(), updated_at=now()
			WHERE status='OPEN' AND ((expires_at IS NOT NULL AND expires_at <= now()) OR dedupe_key <> ALL($1::text[]))`, keys)
	}
	if err != nil {
		return err
	}

	for _, cand := range candidates {
		var prevStatus, prevPriority string
		var prevUpdated time.Time
		err := tx.QueryRow(ctx,
			`SELECT status, priority, updated_at FROM coordination_recommendations
			 WHERE dedupe_key=$1 AND status <> 'OPEN' ORDER BY updated_at DESC LIMIT 1`,
			cand.DedupeKey).Scan(&prevStatus, &prevPriority, &prevUpdated)
		if err == nil {
			existing := &coordination.ExistingRecommendation{
				Status:    coordination.Status(prevStatus),
				Priority:  coordination.Priority(prevPriority),
				UpdatedAt: prevUpdated,
			}
			if !coordination.ShouldRecreate(existing, cand, now, th) {
				continue
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		evidence, err := json.Marshal(cand.Evidence)
		if err != nil {
			return err
		}
		expiresAt := now.Add(cand.ExpiresIn)
		_, err = tx.Exec(ctx, `
			INSERT INTO coordination_recommendations
			  (recommendation_type, priority, title, description, suggested_action,
			   affected_station_id, affected_route_id, affected_provider_id, dedupe_key,
			   evidence, confidence, confidence_level, expires_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
			ON CONFLICT (dedupe_key) WHERE status = 'OPEN' DO UPDATE SET
			  priority = EXCLUDED.priority,
			  title = EXCLUDED.title,
			  description = EXCLUDED.description,
			  suggested_action = EXCLUDED.suggested_action,
			  evidence = EXCLUDED.evidence,
			  confidence = EXCLUDED.confidence,
			  confidence_level = EXCLUDED.confidence_level,
			  expires_at = EXCLUDED.expires_at,
			  updated_at = now()`,
			cand.Type, cand.Priority, cand.Title, cand.Description, cand.SuggestedAction,
			nullUUID(cand.StationID), nullUUID(cand.RouteID), nullUUID(cand.ProviderID), cand.DedupeKey,
			evidence, cand.Confidence, cand.ConfidenceLevel, expiresAt)
		if err != nil {
			return err
		}
	}
	return nil
}

func nullUUID(id string) any {
	if id == "" {
		return nil
	}
	return id
}

// --- read side ------------------------------------------------------------

const coordinationRecommendationSelect = `
SELECT cr.id, cr.recommendation_type, cr.priority, cr.title, cr.description, cr.suggested_action,
       cr.affected_station_id::text, COALESCE(st.name, ''),
       cr.affected_route_id::text, COALESCE(rt.name, ''),
       cr.affected_provider_id::text, COALESCE(tp.name, ''),
       cr.evidence, cr.confidence, cr.confidence_level, cr.status,
       cr.generated_at, cr.updated_at, cr.expires_at, cr.resolved_at, cr.status_note
FROM coordination_recommendations cr
LEFT JOIN stations st ON st.id = cr.affected_station_id
LEFT JOIN routes rt ON rt.id = cr.affected_route_id
LEFT JOIN transport_providers tp ON tp.id = cr.affected_provider_id`

const coordinationRecommendationOrder = `
ORDER BY CASE cr.priority WHEN 'CRITICAL' THEN 4 WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 ELSE 1 END DESC,
         cr.confidence DESC, cr.generated_at DESC`

func scanCoordinationRecommendation(row pgx.Row) (coordination.Recommendation, error) {
	var rec coordination.Recommendation
	var evidence []byte
	err := row.Scan(&rec.ID, &rec.RecommendationType, &rec.Priority, &rec.Title, &rec.Description,
		&rec.SuggestedAction, &rec.AffectedStationID, &rec.AffectedStationName,
		&rec.AffectedRouteID, &rec.AffectedRouteName, &rec.AffectedProviderID, &rec.AffectedProviderName,
		&evidence, &rec.Confidence, &rec.ConfidenceLevel, &rec.Status,
		&rec.GeneratedAt, &rec.UpdatedAt, &rec.ExpiresAt, &rec.ResolvedAt, &rec.StatusNote)
	if err != nil {
		return rec, err
	}
	if len(evidence) > 0 {
		if err := json.Unmarshal(evidence, &rec.Evidence); err != nil {
			return rec, fmt.Errorf("decode recommendation evidence: %w", err)
		}
	}
	return rec, nil
}

type coordinationFilter struct {
	Status    string
	Priority  string
	Type      string
	StationID string
	Limit     int
	Offset    int
}

func (f coordinationFilter) where() (string, []any) {
	conds := []string{}
	args := []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		conds = append(conds, fmt.Sprintf(cond, len(args)))
	}
	if f.Status != "" {
		add("cr.status=$%d", f.Status)
	}
	if f.Priority != "" {
		add("cr.priority=$%d", f.Priority)
	}
	if f.Type != "" {
		add("cr.recommendation_type=$%d", f.Type)
	}
	if f.StationID != "" {
		add("cr.affected_station_id=$%d", f.StationID)
	}
	if len(conds) == 0 {
		return "", args
	}
	return " WHERE " + strings.Join(conds, " AND "), args
}

func (s *Server) queryCoordinationRecommendations(ctx context.Context, f coordinationFilter) ([]coordination.Recommendation, int, error) {
	where, args := f.where()
	var total int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM coordination_recommendations cr`+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	args = append(args, f.Limit, f.Offset)
	q := coordinationRecommendationSelect + where + coordinationRecommendationOrder +
		fmt.Sprintf(" LIMIT $%d OFFSET $%d", len(args)-1, len(args))
	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []coordination.Recommendation{}
	for rows.Next() {
		rec, err := scanCoordinationRecommendation(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, rec)
	}
	return out, total, rows.Err()
}

func (s *Server) getCoordinationRecommendation(ctx context.Context, id string) (coordination.Recommendation, error) {
	rec, err := scanCoordinationRecommendation(s.pool.QueryRow(ctx,
		coordinationRecommendationSelect+` WHERE cr.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return rec, httpx.NotFound("recommendation not found")
	}
	return rec, err
}

// --- HTTP handlers --------------------------------------------------------

func (s *Server) handleCoordinationOverview(w http.ResponseWriter, r *http.Request) {
	s.ensureCoordinationEvaluated(r.Context())

	var o coordination.Overview
	err := s.pool.QueryRow(r.Context(), `
		SELECT count(*) FILTER (WHERE status='OPEN'),
		       count(*) FILTER (WHERE status='OPEN' AND priority='CRITICAL'),
		       count(*) FILTER (WHERE status='OPEN' AND priority='HIGH'),
		       count(*) FILTER (WHERE status='OPEN' AND priority='MEDIUM'),
		       count(*) FILTER (WHERE status='OPEN' AND priority='LOW'),
		       count(*) FILTER (WHERE status='OPEN' AND recommendation_type='REQUEST_PROVIDER_UPDATE'),
		       count(DISTINCT affected_station_id) FILTER (WHERE status='OPEN' AND affected_station_id IS NOT NULL),
		       count(*) FILTER (WHERE status='OPEN' AND recommendation_type='REVIEW_VEHICLE_ALLOCATION')
		FROM coordination_recommendations`).Scan(&o.Open, &o.Critical, &o.High, &o.Medium, &o.Low,
		&o.ProviderUpdates, &o.StationsUnderPressure, &o.AllocationReviews)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	top, _, err := s.queryCoordinationRecommendations(r.Context(), coordinationFilter{
		Status: string(coordination.StatusOpen), Limit: 5,
	})
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"overview":              o,
		"recommendations":       top,
		"evaluatedAt":           time.Now().UTC(),
		"recommendationPolicy":  "Advisory only. ROVA never dispatches vehicles or changes provider availability.",
		"managementActionsOnly": true,
	})
}

func (s *Server) handleListCoordinationRecommendations(w http.ResponseWriter, r *http.Request) {
	f, err := parseCoordinationFilter(r)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if f.Status == string(coordination.StatusOpen) {
		s.ensureCoordinationEvaluated(r.Context())
	}
	recs, total, err := s.queryCoordinationRecommendations(r.Context(), f)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"recommendations": recs,
		"total":           total,
		"limit":           f.Limit,
		"offset":          f.Offset,
		"hasMore":         f.Offset+len(recs) < total,
	})
}

func parseCoordinationFilter(r *http.Request) (coordinationFilter, error) {
	q := r.URL.Query()
	f := coordinationFilter{
		Status:    strings.ToUpper(strings.TrimSpace(q.Get("status"))),
		Priority:  strings.ToUpper(strings.TrimSpace(q.Get("priority"))),
		Type:      strings.ToUpper(strings.TrimSpace(q.Get("type"))),
		StationID: strings.TrimSpace(q.Get("stationId")),
		Limit:     queryInt(r, "limit", 20, 1, 100),
		Offset:    queryInt(r, "offset", 0, 0, 1_000_000),
	}
	if f.Status == "" {
		f.Status = string(coordination.StatusOpen)
	}
	if f.Status == "ALL" {
		f.Status = ""
	}
	if f.Status != "" && !coordination.Status(f.Status).Valid() {
		return f, httpx.BadRequest("status must be OPEN, DISMISSED, RESOLVED, EXPIRED or ALL")
	}
	if f.Priority != "" && f.Priority != "ALL" && !coordination.Priority(f.Priority).Valid() {
		return f, httpx.BadRequest("invalid priority")
	}
	if f.Priority == "ALL" {
		f.Priority = ""
	}
	if f.Type != "" && f.Type != "ALL" && !coordination.RecommendationType(f.Type).Valid() {
		return f, httpx.BadRequest("invalid recommendation type")
	}
	if f.Type == "ALL" {
		f.Type = ""
	}
	if f.StationID != "" && !validUUID(f.StationID) {
		return f, httpx.BadRequest("stationId must be a valid UUID")
	}
	return f, nil
}

func (s *Server) handleGetCoordinationRecommendation(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid recommendation id"))
		return
	}
	rec, err := s.getCoordinationRecommendation(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"recommendation": rec})
}

func (s *Server) handleDismissCoordinationRecommendation(w http.ResponseWriter, r *http.Request) {
	s.updateCoordinationStatus(w, r, coordination.StatusDismissed, "coordination.recommendation.dismiss")
}

func (s *Server) handleResolveCoordinationRecommendation(w http.ResponseWriter, r *http.Request) {
	s.updateCoordinationStatus(w, r, coordination.StatusResolved, "coordination.recommendation.resolve")
}

func (s *Server) updateCoordinationStatus(w http.ResponseWriter, r *http.Request, target coordination.Status, auditAction string) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid recommendation id"))
		return
	}
	var req struct {
		Note string `json:"note"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	note := strings.TrimSpace(req.Note)
	if len([]rune(note)) > 300 {
		httpx.Error(w, httpx.BadRequest("note must be at most 300 characters"))
		return
	}

	tag, err := s.pool.Exec(r.Context(),
		`UPDATE coordination_recommendations
		 SET status=$1, resolved_at=now(), updated_at=now(), status_changed_by=$2, status_note=$3
		 WHERE id=$4 AND status='OPEN'`,
		target, u.ID, note, id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		var status string
		err := s.pool.QueryRow(r.Context(), `SELECT status FROM coordination_recommendations WHERE id=$1`, id).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			httpx.Error(w, httpx.NotFound("recommendation not found"))
			return
		}
		if err != nil {
			httpx.Error(w, err)
			return
		}
		httpx.Error(w, httpx.Conflict("only OPEN recommendations can be updated (current: "+status+")"))
		return
	}
	s.audit(r.Context(), u.ID, auditAction, "coordination_recommendation", id, map[string]any{"status": target})
	rec, err := s.getCoordinationRecommendation(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"recommendation": rec})
}

func (s *Server) handleStationPressure(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}

	var pressure coordination.StationPressure
	station := coordination.StationInput{ID: id}
	err := s.pool.QueryRow(r.Context(), `
		SELECT st.name,
		       COALESCE(lo.queue_size, 0), (lo.id IS NOT NULL), lo.observed_at,
		       COALESCE(lo.source, ''), COALESCE(lo.verification_status = 'VERIFIED', FALSE),
		       COALESCE(oc.n, 0), COALESCE(oc.max_sort, 0)::int,
		       COALESCE(bl.n, 0), COALESCE(j15.n, 0), COALESCE(jp15.n, 0),
		       COALESCE(av.available, 0), COALESCE(av.avg_capacity, 0)
		FROM stations st
		LEFT JOIN LATERAL (
			SELECT id, queue_size, observed_at, source, verification_status
			FROM queue_observations q WHERE q.station_id = st.id
			ORDER BY q.observed_at DESC LIMIT 1
		) lo ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n, COALESCE(max(sort_key), 0) AS max_sort
			FROM queue_check_ins qc WHERE qc.station_id = st.id AND qc.status='ACTIVE'
		) oc ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_position_events e
			WHERE e.station_id = st.id AND e.event_type='BOARDED' AND e.created_at >= now() - interval '1 hour'
		) bl ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_position_events e
			WHERE e.station_id = st.id AND e.event_type='JOINED' AND e.created_at >= now() - interval '15 minutes'
		) j15 ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS n FROM queue_position_events e
			WHERE e.station_id = st.id AND e.event_type='JOINED'
			  AND e.created_at >= now() - interval '30 minutes' AND e.created_at < now() - interval '15 minutes'
		) jp15 ON TRUE
		LEFT JOIN LATERAL (
			SELECT count(*) AS available, COALESCE(AVG(capacity), 0)::int AS avg_capacity
			FROM vehicles v
			WHERE v.current_station_id = st.id AND v.active_deployment_id IS NULL
			  AND v.status IN ('AT_HOME_STATION','BOARDING','FULL')
		) av ON TRUE
		WHERE st.id=$1 AND st.active = TRUE`, id).
		Scan(&station.Name, &station.QueueSize, &station.HasObservation, &station.ObservedAt,
			&station.ObservationSource, &station.ObservationVerified,
			&station.ActiveCheckIns, &station.MaxSortKey,
			&station.BoardingsLastHour, &station.JoinsLast15, &station.JoinsPrev15,
			&station.AvailableVehicles, &station.AvgCapacity)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("station not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	now := time.Now()
	assess := coordination.AssessStation(now, station)
	th := coordinationThresholds()
	waitMin := 0
	if assess.Wait.Available {
		waitMin = assess.Wait.PointMinutes
	}

	pressure = coordination.StationPressure{
		StationID: id, StationName: station.Name,
		QueueSize: assess.QueueSize, ReportedQueueSize: station.QueueSize,
		HasObservation: station.HasObservation, ActiveCheckIns: station.ActiveCheckIns,
		Freshness: assess.Freshness, AgeMinutes: assess.AgeMinutes, Activity: assess.Trend,
		Wait: assess.Wait, ConfidenceLevel: assess.Confidence.Level, ConfidenceScore: assess.Confidence.Score,
		ConfidenceReasons:        assess.Confidence.Reasons,
		AvailableManagedVehicles: station.AvailableVehicles,
		AverageCapacity:          station.AvgCapacity,
		ManagedCapacity:          station.AvailableVehicles * station.AvgCapacity,
		BoardingsLastHour:        station.BoardingsLastHour,
		Band:                     coordination.PressureBand(assess.QueueSize, waitMin, assess.Trend, assess.Confidence.Score, th),
		Limitations:              []string{}, Services: []coordination.StationServiceSummary{},
	}
	if station.JoinsLast15 > 0 {
		pressure.ArrivalsPerMinute = float64(station.JoinsLast15) / 15
	}
	if !station.HasObservation {
		pressure.Limitations = append(pressure.Limitations, "no queue observation reported - queue size comes only from check-ins")
	} else if assess.Freshness != domain.FreshnessRecent {
		pressure.Limitations = append(pressure.Limitations, "latest queue observation is "+strings.ToLower(assess.Freshness))
	}
	if !assess.Wait.Available {
		pressure.Limitations = append(pressure.Limitations, "no service-rate evidence for a wait estimate")
	}

	svcRows, err := s.pool.Query(r.Context(), `
		SELECT ts.id, ts.name, tp.name, ts.category, ts.service_status, ts.vehicles_available,
		       ts.capacity, ts.status_updated_at, ts.origin_station_id = $1, ts.destination_station_id = $1
		FROM transport_services ts
		JOIN transport_providers tp ON tp.id = ts.provider_id
		WHERE ts.active AND tp.active AND (ts.origin_station_id = $1 OR ts.destination_station_id = $1)
		ORDER BY tp.name ASC, ts.name ASC`, id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer svcRows.Close()
	for svcRows.Next() {
		var summary coordination.StationServiceSummary
		var status domain.ServiceStatus
		var vehicles int
		var atOrigin, atDestination bool
		if err := svcRows.Scan(&summary.ID, &summary.Name, &summary.ProviderName, &summary.Category,
			&status, &vehicles, &summary.Capacity, &summary.StatusUpdatedAt, &atOrigin, &atDestination); err != nil {
			httpx.Error(w, err)
			return
		}
		summary.VehiclesAvailable = vehicles
		summary.Availability, summary.Freshness = domain.DeriveAvailability(true, status, vehicles, summary.StatusUpdatedAt, now)
		switch {
		case atOrigin && atDestination:
			summary.Endpoint = "BOTH"
		case atOrigin:
			summary.Endpoint = "ORIGIN"
		default:
			summary.Endpoint = "DESTINATION"
		}
		pressure.Services = append(pressure.Services, summary)
	}
	if err := svcRows.Err(); err != nil {
		httpx.Error(w, err)
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"pressure": pressure})
}
