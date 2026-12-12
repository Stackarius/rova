package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

const defaultQueueCheckInTTL = 30 * time.Minute
const defaultQueueSpacingMetres = 0.8

type queueJoinRequest struct {
	Confirmed bool `json:"confirmed"`
}

type queueCorrectRequest struct {
	Position int `json:"position"`
}

func (s *Server) queueTTL() time.Duration {
	if s.cfg != nil && s.cfg.QueueCheckInTTL > 0 {
		return s.cfg.QueueCheckInTTL
	}
	return defaultQueueCheckInTTL
}

func (s *Server) queueSpacing() float64 {
	if s.cfg != nil && s.cfg.QueueSpacingMetres > 0 {
		return s.cfg.QueueSpacingMetres
	}
	return defaultQueueSpacingMetres
}

func (s *Server) queueBaseline() float64 {
	if s.cfg != nil && s.cfg.QueueBaselineBoardings > 0 {
		return s.cfg.QueueBaselineBoardings
	}
	return domain.DefaultBaselineBoardingsPerHour
}

// queueCalibration estimates person spacing from boardings observed in the
// calibration window. It returns the spacing, the boarding count, and whether
// the spacing was actually calibrated (enough recent data).
func (s *Server) queueCalibration(ctx context.Context, tx pgx.Tx, stationID string) (float64, int, bool) {
	var boardings int
	err := tx.QueryRow(ctx,
		`SELECT COUNT(*) FROM queue_position_events
		 WHERE station_id=$1 AND event_type='BOARDED'
		   AND created_at >= now() - $2 * interval '1 minute'`,
		stationID, domain.CalibrationWindowMinutes).Scan(&boardings)
	if err != nil {
		return s.queueSpacing(), 0, false
	}
	spacing, calibrated := domain.CalibrateSpacing(
		s.queueSpacing(), boardings, domain.CalibrationWindowMinutes, s.queueBaseline())
	return spacing, boardings, calibrated
}

func (s *Server) handleJoinQueue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	var req queueJoinRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if !req.Confirmed {
		httpx.Error(w, httpx.BadRequest("confirmed must be true"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	if _, err := tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, stationID); err != nil {
		httpx.Error(w, err)
		return
	}

	if err := expireQueueCheckIns(r.Context(), tx, stationID); err != nil {
		httpx.Error(w, err)
		return
	}

	var stationExists bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM stations WHERE id=$1 AND active=true)`, stationID).Scan(&stationExists); err != nil {
		httpx.Error(w, err)
		return
	}
	if !stationExists {
		httpx.Error(w, httpx.NotFound("station not found"))
		return
	}

	sessionID, err := activeQueueSession(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}

	var duplicate bool
	if err := tx.QueryRow(r.Context(),
		`SELECT EXISTS(SELECT 1 FROM queue_check_ins WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE')`,
		sessionID, u.ID).Scan(&duplicate); err != nil {
		httpx.Error(w, err)
		return
	}
	if duplicate {
		httpx.Error(w, httpx.NewError(http.StatusConflict, "QUEUE_ALREADY_ACTIVE", "You already have an active check-in at this station."))
		return
	}

	var position int
	// Append behind the larger of the app check-in line and the latest
	// reported queue size, so a station observed at 24 people starts you at 25
	// instead of 1 when nobody has checked in through the app yet.
	if err := tx.QueryRow(r.Context(),
		`SELECT GREATEST(
			COALESCE((SELECT MAX(estimated_position) FROM queue_check_ins WHERE queue_session_id=$1 AND status='ACTIVE'),0),
			COALESCE((SELECT queue_size FROM queue_observations WHERE station_id=$2 ORDER BY observed_at DESC LIMIT 1),0)
		 ) + 1`, sessionID, stationID).Scan(&position); err != nil {
		httpx.Error(w, err)
		return
	}
	var checkInID string
	expiresAt := time.Now().Add(s.queueTTL())
	if err := tx.QueryRow(r.Context(),
		`INSERT INTO queue_check_ins
		 (queue_session_id, station_id, user_id, estimated_position, status, joined_at, renewed_at, expires_at)
		 VALUES ($1,$2,$3,$4,'ACTIVE',now(),now(),$5)
		 RETURNING id`, sessionID, stationID, u.ID, position, expiresAt).Scan(&checkInID); err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,NULL,$5,'JOINED','Student joined the queue')`,
		checkInID, sessionID, stationID, u.ID, position); err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), `UPDATE queue_sessions SET last_activity_at=now(), expires_at=NULL WHERE id=$1`, sessionID); err != nil {
		httpx.Error(w, err)
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "queue.join", "station", stationID, map[string]any{"sessionId": sessionID, "position": position})
	httpx.JSON(w, http.StatusCreated, map[string]any{"checkInId": checkInID, "sessionId": sessionID, "estimatedPosition": position})
}

func (s *Server) handleLeaveQueue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := expireQueueCheckIns(r.Context(), tx, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	sessionID, err := activeQueueSession(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	var checkInID string
	var oldPosition int
	err = tx.QueryRow(r.Context(),
		`SELECT id, estimated_position FROM queue_check_ins
		 WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE' FOR UPDATE`,
		sessionID, u.ID).Scan(&checkInID, &oldPosition)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("active queue check-in not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE queue_check_ins SET status='LEFT', updated_at=now() WHERE id=$1`, checkInID); err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,$5,NULL,'LEFT','Student left the queue')`,
		checkInID, sessionID, stationID, u.ID, oldPosition); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := recalculateQueuePositions(r.Context(), tx, sessionID, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "queue.leave", "station", stationID, map[string]any{"sessionId": sessionID})
	httpx.JSON(w, http.StatusOK, map[string]any{"left": true})
}

func (s *Server) handleRenewQueue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := expireQueueCheckIns(r.Context(), tx, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	sessionID, err := activeQueueSession(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	var checkInID string
	var position int
	err = tx.QueryRow(r.Context(),
		`SELECT id, estimated_position FROM queue_check_ins
		 WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE' FOR UPDATE`,
		sessionID, u.ID).Scan(&checkInID, &position)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("active queue check-in not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	expiresAt := time.Now().Add(s.queueTTL())
	if _, err := tx.Exec(r.Context(),
		`UPDATE queue_check_ins SET renewed_at=now(), expires_at=$1, updated_at=now() WHERE id=$2`,
		expiresAt, checkInID); err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,$5,$5,'RENEWED','Student renewed the queue check-in')`,
		checkInID, sessionID, stationID, u.ID, position); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"renewed": true, "expiresAt": expiresAt})
}

func (s *Server) handleCorrectQueuePosition(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	checkInID := r.PathValue("id")
	if !validUUID(checkInID) {
		httpx.Error(w, httpx.BadRequest("invalid check-in id"))
		return
	}
	var req queueCorrectRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var sessionID, stationID string
	var oldPosition int
	err = tx.QueryRow(r.Context(),
		`SELECT queue_session_id, station_id, estimated_position FROM queue_check_ins
		 WHERE id=$1 AND user_id=$2 AND status='ACTIVE' FOR UPDATE`,
		checkInID, u.ID).Scan(&sessionID, &stationID, &oldPosition)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("active queue check-in not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := expireQueueCheckIns(r.Context(), tx, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	var activeCount int
	if err := tx.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM queue_check_ins WHERE queue_session_id=$1 AND status='ACTIVE'`,
		sessionID).Scan(&activeCount); err != nil {
		httpx.Error(w, err)
		return
	}
	// Corrections may target the whole estimated line, not just the people
	// who checked in through the app: the reported size and the furthest
	// estimated position both describe the physical queue.
	var estimatedSize int
	if err := tx.QueryRow(r.Context(),
		`SELECT GREATEST($1,
			COALESCE((SELECT queue_size FROM queue_observations WHERE station_id=$2 ORDER BY observed_at DESC LIMIT 1),0),
			COALESCE((SELECT MAX(estimated_position) FROM queue_check_ins WHERE queue_session_id=$3 AND status='ACTIVE'),0)
		 )`, activeCount, stationID, sessionID).Scan(&estimatedSize); err != nil {
		httpx.Error(w, err)
		return
	}
	if req.Position < 1 || req.Position > estimatedSize {
		httpx.Error(w, httpx.BadRequest("position must be within the estimated queue"))
		return
	}
	if req.Position == oldPosition {
		httpx.Error(w, httpx.BadRequest("position is unchanged"))
		return
	}

	if req.Position < oldPosition {
		if _, err := tx.Exec(r.Context(),
			`UPDATE queue_check_ins SET estimated_position=estimated_position+1, updated_at=now()
			 WHERE queue_session_id=$1 AND status='ACTIVE' AND estimated_position >= $2 AND estimated_position < $3`,
			sessionID, req.Position, oldPosition); err != nil {
			httpx.Error(w, err)
			return
		}
	} else {
		if _, err := tx.Exec(r.Context(),
			`UPDATE queue_check_ins SET estimated_position=estimated_position-1, updated_at=now()
			 WHERE queue_session_id=$1 AND status='ACTIVE' AND estimated_position > $2 AND estimated_position <= $3`,
			sessionID, oldPosition, req.Position); err != nil {
			httpx.Error(w, err)
			return
		}
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE queue_check_ins SET estimated_position=$1, position_corrected_at=now(), updated_at=now() WHERE id=$2`,
		req.Position, checkInID); err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,$5,$6,'POSITION_CORRECTED','Student corrected their estimated position')`,
		checkInID, sessionID, stationID, u.ID, oldPosition, req.Position); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"corrected": true, "estimatedPosition": req.Position})
}

func (s *Server) handleQueueLive(w http.ResponseWriter, r *http.Request) {
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := expireQueueCheckIns(r.Context(), tx, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	sessionID, err := activeQueueSession(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	live, err := s.buildQueueLive(r.Context(), tx, sessionID, stationID, currentUser(r).ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"queue": live})
}

func (s *Server) handleQueueMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if err := expireQueueCheckIns(r.Context(), tx, stationID); err != nil {
		httpx.Error(w, err)
		return
	}
	sessionID, err := activeQueueSession(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	var me domain.QueueMe
	var checkInID string
	var position int
	var expiresAt time.Time
	var corrected *time.Time
	err = tx.QueryRow(r.Context(),
		`SELECT id, estimated_position, expires_at, position_corrected_at
		 FROM queue_check_ins
		 WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE'`,
		sessionID, u.ID).Scan(&checkInID, &position, &expiresAt, &corrected)
	if errors.Is(err, pgx.ErrNoRows) {
		me = domain.QueueMe{Active: false, Status: "NOT_CHECKED_IN"}
	} else if err != nil {
		httpx.Error(w, err)
		return
	} else {
		spacing, _, _ := s.queueCalibration(r.Context(), tx, stationID)
		minM, maxM := domain.EstimateQueueDistance(position, spacing)
		// The stored position already accounts for the reported physical
		// queue, so people ahead is simply everything before it.
		ahead := position - 1
		me = domain.QueueMe{
			Active:              true,
			CheckInID:           checkInID,
			SessionID:           sessionID,
			EstimatedPosition:   position,
			PeopleAhead:         ahead,
			DistanceMinM:        roundQueueMetres(minM),
			DistanceMaxM:        roundQueueMetres(maxM),
			SpacingMetres:       spacing,
			ExpiresAt:           expiresAt,
			PositionCorrectedAt: corrected,
			Status:              "ACTIVE",
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"me": me})
}

func activeQueueSession(ctx context.Context, tx pgx.Tx, stationID string) (string, error) {
	var sessionID string
	err := tx.QueryRow(ctx,
		`SELECT id FROM queue_sessions WHERE station_id=$1 AND status='ACTIVE'`,
		stationID).Scan(&sessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx,
			`INSERT INTO queue_sessions (station_id,status,started_at,last_activity_at)
			 VALUES ($1,'ACTIVE',now(),now()) RETURNING id`,
			stationID).Scan(&sessionID)
	}
	return sessionID, err
}

func expireQueueCheckIns(ctx context.Context, tx pgx.Tx, stationID string) error {
	rows, err := tx.Query(ctx,
		`SELECT qc.id, qc.queue_session_id, qc.user_id, qc.estimated_position
		 FROM queue_check_ins qc
		 WHERE qc.station_id=$1 AND qc.status='ACTIVE' AND qc.expires_at<=now()
		 FOR UPDATE`,
		stationID)
	if err != nil {
		return err
	}
	type expiredCheckIn struct {
		id, sessionID, userID string
		position              int
	}
	expired := []expiredCheckIn{}
	for rows.Next() {
		var item expiredCheckIn
		if err := rows.Scan(&item.id, &item.sessionID, &item.userID, &item.position); err != nil {
			rows.Close()
			return err
		}
		expired = append(expired, item)
	}
	rows.Close()
	for _, item := range expired {
		if _, err := tx.Exec(ctx,
			`UPDATE queue_check_ins SET status='EXPIRED', updated_at=now() WHERE id=$1`,
			item.id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO queue_position_events
			 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
			 VALUES ($1,$2,$3,$4,$5,NULL,'EXPIRED','Check-in expired')`,
			item.id, item.sessionID, stationID, item.userID, item.position); err != nil {
			return err
		}
		if err := recalculateQueuePositions(ctx, tx, item.sessionID, stationID); err != nil {
			return err
		}
	}
	return nil
}

func recalculateQueuePositions(ctx context.Context, tx pgx.Tx, sessionID, stationID string) error {
	rows, err := tx.Query(ctx,
		`SELECT id, estimated_position
		 FROM queue_check_ins
		 WHERE queue_session_id=$1 AND status='ACTIVE'
		 ORDER BY estimated_position ASC, joined_at ASC`,
		sessionID)
	if err != nil {
		return err
	}
	type checkIn struct {
		id          string
		oldPosition int
	}
	checkIns := []checkIn{}
	for rows.Next() {
		var item checkIn
		if err := rows.Scan(&item.id, &item.oldPosition); err != nil {
			rows.Close()
			return err
		}
		checkIns = append(checkIns, item)
	}
	rows.Close()
	for index, item := range checkIns {
		newPosition := index + 1
		if item.oldPosition == newPosition {
			continue
		}
		if _, err := tx.Exec(ctx,
			`UPDATE queue_check_ins SET estimated_position=$1, updated_at=now() WHERE id=$2`,
			newPosition, item.id); err != nil {
			return err
		}
		var userID string
		if err := tx.QueryRow(ctx, `SELECT user_id FROM queue_check_ins WHERE id=$1`, item.id).Scan(&userID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO queue_position_events
			 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
			 VALUES ($1,$2,$3,$4,$5,$6,'RECALCULATED','Queue position recalculated')`,
			item.id, sessionID, stationID, userID, item.oldPosition, newPosition); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE queue_sessions SET last_activity_at=now() WHERE id=$1`, sessionID); err != nil {
		return err
	}
	return nil
}

func (s *Server) buildQueueLive(ctx context.Context, tx pgx.Tx, sessionID, stationID, currentUserID string) (domain.QueueLive, error) {
	var stationName string
	if err := tx.QueryRow(ctx, `SELECT name FROM stations WHERE id=$1`, stationID).Scan(&stationName); err != nil {
		return domain.QueueLive{}, err
	}
	var activeCount, maxPosition int
	if err := tx.QueryRow(ctx,
		`SELECT COUNT(*), COALESCE(MAX(estimated_position),0) FROM queue_check_ins WHERE queue_session_id=$1 AND status='ACTIVE'`,
		sessionID).Scan(&activeCount, &maxPosition); err != nil {
		return domain.QueueLive{}, err
	}

	var queueSize int
	var hasObservation bool
	var verified bool
	var ageMinutes int
	var observedAt time.Time
	err := tx.QueryRow(ctx,
		`SELECT queue_size, observed_at, verification_status='VERIFIED' FROM queue_observations
		 WHERE station_id=$1 ORDER BY observed_at DESC LIMIT 1`,
		stationID).Scan(&queueSize, &observedAt, &verified)
	if errors.Is(err, pgx.ErrNoRows) {
		queueSize = maxPosition
		ageMinutes = 999999
	} else if err != nil {
		return domain.QueueLive{}, err
	} else {
		hasObservation = true
		ageMinutes = int(time.Since(observedAt).Minutes())
	}
	observedSize := queueSize
	// The estimated line covers both the reported physical queue and the
	// furthest position anyone has claimed, so positions never exceed it.
	if maxPosition > queueSize {
		queueSize = maxPosition
	}
	if activeCount > queueSize {
		queueSize = activeCount
	}

	activity := "STABLE"
	rows, err := tx.Query(ctx,
		`SELECT queue_size FROM queue_observations
		 WHERE station_id=$1 ORDER BY observed_at DESC LIMIT 2`,
		stationID)
	if err == nil {
		sizes := []int{}
		for rows.Next() {
			var size int
			if rows.Scan(&size) == nil {
				sizes = append(sizes, size)
			}
		}
		rows.Close()
		if len(sizes) >= 2 {
			activity = domain.QueueActivity(sizes)
		}
	}

	freshness := "NO_DATA"
	if hasObservation {
		freshness = domain.Freshness(time.Duration(ageMinutes) * time.Minute)
	}
	spacing, boardings, calibrated := s.queueCalibration(ctx, tx, stationID)
	confidence := domain.ScoreQueueConfidence(domain.QueueConfidenceInput{
		HasObservation:  hasObservation,
		Verified:        verified,
		Freshness:       freshness,
		ActiveCheckIns:  activeCount,
		ObservedSize:    observedSize,
		RecentBoardings: boardings,
	})

	var availableBuses, avgCapacity int
	_ = tx.QueryRow(ctx,
		`SELECT COUNT(*), COALESCE(AVG(capacity),0)::int FROM vehicles
		 WHERE current_station_id=$1 AND active_deployment_id IS NULL
		   AND status IN ('AT_HOME_STATION','BOARDING','FULL')`,
		stationID).Scan(&availableBuses, &avgCapacity)
	wait := domain.EstimateWait(queueSize, availableBuses, avgCapacity)

	participantRows, err := tx.Query(ctx,
		`SELECT id, estimated_position, joined_at, user_id
		 FROM queue_check_ins
		 WHERE queue_session_id=$1 AND status='ACTIVE'
		 ORDER BY estimated_position ASC`,
		sessionID)
	if err != nil {
		return domain.QueueLive{}, err
	}
	participants := []domain.QueueParticipant{}
	for participantRows.Next() {
		var checkInID, userID string
		var position int
		var joinedAt time.Time
		if err := participantRows.Scan(&checkInID, &position, &joinedAt, &userID); err != nil {
			participantRows.Close()
			return domain.QueueLive{}, err
		}
		participants = append(participants, domain.QueueParticipant{
			CheckInID:         checkInID,
			EstimatedPosition: position,
			JoinedAt:          joinedAt,
			IsCurrentUser:     userID == currentUserID,
		})
	}
	participantRows.Close()

	lastUpdated := time.Now()
	if hasObservation && observedAt.After(lastUpdated) {
		lastUpdated = observedAt
	}
	return domain.QueueLive{
		SessionID:          sessionID,
		StationID:          stationID,
		StationName:        stationName,
		EstimatedQueueSize: queueSize,
		QueueLengthMinM:    roundQueueMetres(float64(queueSize) * spacing * 0.75),
		QueueLengthMaxM:    roundQueueMetres(float64(queueSize) * spacing * 1.25),
		SpacingMetres:      spacing,
		SpacingCalibrated:  calibrated,
		BoardingsLastHour:  boardings,
		Activity:           activity,
		Freshness:          freshness,
		AgeMinutes:         ageMinutes,
		Confidence:         confidence.Level,
		ConfidenceScore:    confidence.Score,
		ConfidenceReasons:  confidence.Reasons,
		Wait:               wait,
		Participants:       participants,
		LastUpdatedAt:      lastUpdated,
	}, nil
}

func roundQueueMetres(value float64) float64 {
	return float64(int(value*10+0.5)) / 10
}

// removeBoardedPassenger removes a student's active queue check-in after an
// accepted boarding validation and recalculates all remaining positions.
func removeBoardedPassenger(ctx context.Context, tx pgx.Tx, stationID, userID string) error {
	var sessionID string
	err := tx.QueryRow(ctx,
		`SELECT id FROM queue_sessions WHERE station_id=$1 AND status='ACTIVE'`,
		stationID).Scan(&sessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var checkInID string
	var oldPosition int
	err = tx.QueryRow(ctx,
		`SELECT id, estimated_position FROM queue_check_ins
		 WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE'`,
		sessionID, userID).Scan(&checkInID, &oldPosition)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE queue_check_ins SET status='BOARDED', updated_at=now() WHERE id=$1`,
		checkInID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,$5,NULL,'BOARDED','Operator confirmed boarding')`,
		checkInID, sessionID, stationID, userID, oldPosition); err != nil {
		return err
	}
	return recalculateQueuePositions(ctx, tx, sessionID, stationID)
}
