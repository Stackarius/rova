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

// queueLine describes the estimated physical line at a station. Positions are
// derived, never stored: each check-in carries an absolute sort_key (its
// estimated place in the line) that is only rewritten when the student
// corrects it, so leaving or boarding never renumbers anyone.
type queueLine struct {
	ActiveCount int
	Observed    int // latest reported queue size (0 when none)
	MaxSortKey  int
	ObservedAt  *time.Time
	Verified    bool
}

// loadQueueLine reads the latest observation and the current check-in state.
func loadQueueLine(ctx context.Context, tx pgx.Tx, stationID string) (queueLine, error) {
	var line queueLine
	err := tx.QueryRow(ctx,
		`WITH latest AS (
		   SELECT queue_size, observed_at, verification_status='VERIFIED' AS verified
		   FROM queue_observations WHERE station_id=$1 ORDER BY observed_at DESC LIMIT 1
		 )
		 SELECT
		   (SELECT COUNT(*) FROM queue_check_ins WHERE station_id=$1 AND status='ACTIVE'),
		   COALESCE((SELECT queue_size FROM latest),0),
		   COALESCE((SELECT observed_at FROM latest), NULL),
		   COALESCE((SELECT verified FROM latest),false),
		   COALESCE((SELECT MAX(sort_key) FROM queue_check_ins
		             WHERE station_id=$1 AND status='ACTIVE'),0)::int`,
		stationID).Scan(&line.ActiveCount, &line.Observed, &line.ObservedAt, &line.Verified, &line.MaxSortKey)
	return line, err
}

// size is the estimated length of the line: the reported count, the furthest
// claimed position and the number of check-ins can never disagree.
func (l queueLine) size() int {
	size := l.Observed
	if l.MaxSortKey > size {
		size = l.MaxSortKey
	}
	if l.ActiveCount > size {
		size = l.ActiveCount
	}
	return size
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

	line, err := loadQueueLine(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	// Append behind the whole estimated line.
	sortKey := line.size() + 1
	position := sortKey

	var checkInID string
	expiresAt := time.Now().Add(s.queueTTL())
	if err := tx.QueryRow(r.Context(),
		`INSERT INTO queue_check_ins
		 (queue_session_id, station_id, user_id, sort_key, status, joined_at, renewed_at, expires_at)
		 VALUES ($1,$2,$3,$4::numeric,'ACTIVE',now(),now(),$5)
		 RETURNING id`, sessionID, stationID, u.ID, sortKey, expiresAt).Scan(&checkInID); err != nil {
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
	s.queueHub.publish(stationID)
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
	var position int
	err = tx.QueryRow(r.Context(),
		`SELECT id, sort_key::int FROM queue_check_ins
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
	if _, err := tx.Exec(r.Context(),
		`UPDATE queue_check_ins SET status='LEFT', updated_at=now() WHERE id=$1`, checkInID); err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,$5,NULL,'LEFT','Student left the queue')`,
		checkInID, sessionID, stationID, u.ID, position); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.queueHub.publish(stationID)
	s.notifyQueueMovement(r.Context(), stationID, position)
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
		`SELECT id, sort_key::int FROM queue_check_ins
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
		`SELECT queue_session_id, station_id, sort_key::int FROM queue_check_ins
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

	line, err := loadQueueLine(r.Context(), tx, stationID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if req.Position < 1 || req.Position > line.size() {
		httpx.Error(w, httpx.BadRequest("position must be within the estimated queue"))
		return
	}
	if req.Position == oldPosition {
		httpx.Error(w, httpx.BadRequest("position is unchanged"))
		return
	}

	// Shift the rows between the old and new slot so positions stay unique.
	// This only runs on an explicit correction, never on leave/expire/board.
	if req.Position < oldPosition {
		if _, err := tx.Exec(r.Context(),
			`UPDATE queue_check_ins SET sort_key=sort_key+1, updated_at=now()
			 WHERE queue_session_id=$1 AND status='ACTIVE' AND sort_key >= $2 AND sort_key < $3`,
			sessionID, req.Position, oldPosition); err != nil {
			httpx.Error(w, err)
			return
		}
	} else {
		if _, err := tx.Exec(r.Context(),
			`UPDATE queue_check_ins SET sort_key=sort_key-1, updated_at=now()
			 WHERE queue_session_id=$1 AND status='ACTIVE' AND sort_key > $2 AND sort_key <= $3`,
			sessionID, oldPosition, req.Position); err != nil {
			httpx.Error(w, err)
			return
		}
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE queue_check_ins SET sort_key=$1, position_corrected_at=now(), updated_at=now() WHERE id=$2`,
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
	s.queueHub.publish(stationID)
	httpx.JSON(w, http.StatusOK, map[string]any{"corrected": true, "estimatedPosition": req.Position})
}

func (s *Server) handleQueueLive(w http.ResponseWriter, r *http.Request) {
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	// Every student at a station polls this endpoint, so concurrent polls are
	// coalesced into one database read per station.
	val, err, _ := s.queueLiveGroup.Do(stationID, func() (any, error) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return s.loadQueueLive(ctx, stationID)
	})
	if err != nil {
		httpx.Error(w, err)
		return
	}
	live := val.(domain.QueueLive)
	userID := currentUser(r).ID
	for i := range live.Participants {
		live.Participants[i].IsCurrentUser = live.Participants[i].UserID == userID
	}
	httpx.JSONCached(w, r, http.StatusOK, map[string]any{"queue": live})
}

func (s *Server) loadQueueLive(ctx context.Context, stationID string) (domain.QueueLive, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return domain.QueueLive{}, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, stationID); err != nil {
		return domain.QueueLive{}, err
	}
	if err := expireQueueCheckIns(ctx, tx, stationID); err != nil {
		return domain.QueueLive{}, err
	}
	sessionID, err := activeQueueSession(ctx, tx, stationID)
	if err != nil {
		return domain.QueueLive{}, err
	}
	live, err := s.buildQueueLive(ctx, tx, sessionID, stationID)
	if err != nil {
		return domain.QueueLive{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.QueueLive{}, err
	}
	return live, nil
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
	var joinedAt, expiresAt time.Time
	var corrected *time.Time
	err = tx.QueryRow(r.Context(),
		`SELECT id, sort_key::int, joined_at, expires_at, position_corrected_at
		 FROM queue_check_ins
		 WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE'`,
		sessionID, u.ID).Scan(&checkInID, &position, &joinedAt, &expiresAt, &corrected)
	if errors.Is(err, pgx.ErrNoRows) {
		me = domain.QueueMe{Active: false, Status: "NOT_CHECKED_IN"}
	} else if err != nil {
		httpx.Error(w, err)
		return
	} else {
		spacing, _, _ := s.queueCalibration(r.Context(), tx, stationID)
		minM, maxM := domain.EstimateQueueDistance(position, spacing)
		me = domain.QueueMe{
			Active:              true,
			CheckInID:           checkInID,
			SessionID:           sessionID,
			EstimatedPosition:   position,
			PeopleAhead:         position - 1,
			DistanceMinM:        roundQueueMetres(minM),
			DistanceMaxM:        roundQueueMetres(maxM),
			SpacingMetres:       spacing,
			JoinedAt:            joinedAt,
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

// handleQueueHistory returns the student's ended check-ins (left, boarded or
// expired) so the queue card can still be created after the queue is over.
func (s *Server) handleQueueHistory(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	limit := queryInt(r, "limit", 10, 1, 50)

	rows, err := s.pool.Query(r.Context(),
		`SELECT c.id, c.queue_session_id, c.station_id, st.name, c.status,
		        c.sort_key::int, c.joined_at,
		        GREATEST(c.sort_key, COALESCE((
		          SELECT MAX(e.new_position) FROM queue_position_events e
		          WHERE e.check_in_id=c.id AND e.event_type='JOINED'), 0))::int,
		        COALESCE((
		          SELECT MAX(e.created_at) FROM queue_position_events e
		          WHERE e.check_in_id=c.id AND e.event_type IN ('LEFT','BOARDED','EXPIRED')),
		          c.updated_at)
		   FROM queue_check_ins c
		   JOIN stations st ON st.id=c.station_id
		  WHERE c.user_id=$1 AND c.status<>'ACTIVE'
		  ORDER BY c.joined_at DESC
		  LIMIT $2`,
		u.ID, limit)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	history := []domain.QueueHistoryEntry{}
	for rows.Next() {
		var entry domain.QueueHistoryEntry
		if err := rows.Scan(&entry.CheckInID, &entry.SessionID, &entry.StationID, &entry.StationName,
			&entry.Status, &entry.Position, &entry.JoinedAt, &entry.QueueSize, &entry.EndedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		history = append(history, entry)
	}
	if err := rows.Err(); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"history": history})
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

// expireQueueCheckIns closes overdue check-ins in one statement. Positions are
// sort keys, so nothing needs renumbering afterwards.
func expireQueueCheckIns(ctx context.Context, tx pgx.Tx, stationID string) error {
	_, err := tx.Exec(ctx,
		`WITH expired AS (
		     UPDATE queue_check_ins SET status='EXPIRED', updated_at=now()
		     WHERE station_id=$1 AND status='ACTIVE' AND expires_at<=now()
		     RETURNING id, queue_session_id, user_id, sort_key::int AS position
		 )
		 INSERT INTO queue_position_events
		     (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 SELECT id, queue_session_id, $1, user_id, position, NULL, 'EXPIRED', 'Check-in expired'
		 FROM expired`,
		stationID)
	return err
}

func (s *Server) buildQueueLive(ctx context.Context, tx pgx.Tx, sessionID, stationID string) (domain.QueueLive, error) {
	var stationName string
	if err := tx.QueryRow(ctx, `SELECT name FROM stations WHERE id=$1`, stationID).Scan(&stationName); err != nil {
		return domain.QueueLive{}, err
	}
	line, err := loadQueueLine(ctx, tx, stationID)
	if err != nil {
		return domain.QueueLive{}, err
	}
	activeCount := line.ActiveCount

	ageMinutes := 999999
	freshness := "NO_DATA"
	if line.ObservedAt != nil {
		ageMinutes = int(time.Since(*line.ObservedAt).Minutes())
		freshness = domain.Freshness(time.Duration(ageMinutes) * time.Minute)
	}

	spacing, boardings, calibrated := s.queueCalibration(ctx, tx, stationID)
	confidence := domain.ScoreQueueConfidence(domain.QueueConfidenceInput{
		HasObservation:  line.ObservedAt != nil,
		Verified:        line.Verified,
		Freshness:       freshness,
		ActiveCheckIns:  activeCount,
		ObservedSize:    line.Observed,
		RecentBoardings: boardings,
	})

	signals := loadQueueSignals(ctx, tx, stationID)

	activity := "STABLE"
	sizes := make([]int, 0, len(signals.Points))
	for _, point := range signals.Points {
		sizes = append(sizes, point.Size)
	}
	if len(sizes) >= 2 {
		activity = domain.QueueActivity(sizes)
	}

	var availableBuses, avgCapacity int
	_ = tx.QueryRow(ctx,
		`SELECT COUNT(*), COALESCE(AVG(capacity),0)::int FROM vehicles
		 WHERE current_station_id=$1 AND active_deployment_id IS NULL
		   AND status IN ('AT_HOME_STATION','BOARDING','FULL')`,
		stationID).Scan(&availableBuses, &avgCapacity)
	estimate := estimateLiveQueue(queueEstimateInput{
		Now:            time.Now(),
		Line:           line,
		Signals:        signals,
		AvailableBuses: availableBuses,
		AvgCapacity:    avgCapacity,
		Params:         s.queueEstimateParams(),
	})
	queueSize := estimate.Size
	wait := estimate.Wait

	participantRows, err := tx.Query(ctx,
		`SELECT id, sort_key::int, joined_at, user_id
		 FROM queue_check_ins
		 WHERE queue_session_id=$1 AND status='ACTIVE'
		 ORDER BY sort_key ASC, joined_at ASC`,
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
			UserID:            userID,
		})
	}
	participantRows.Close()
	if err := participantRows.Err(); err != nil {
		return domain.QueueLive{}, err
	}

	lastUpdated := time.Now()
	if line.ObservedAt != nil && line.ObservedAt.After(lastUpdated) {
		lastUpdated = *line.ObservedAt
	}
	return domain.QueueLive{
		SessionID:          sessionID,
		StationID:          stationID,
		StationName:        stationName,
		EstimatedQueueSize: queueSize,
		QueueLengthMinM:    roundQueueMetres(estimate.MinSize * spacing),
		QueueLengthMaxM:    roundQueueMetres(estimate.MaxSize * spacing),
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
// accepted boarding validation.
func removeBoardedPassenger(ctx context.Context, tx pgx.Tx, stationID, userID string) (int, error) {
	var sessionID string
	err := tx.QueryRow(ctx,
		`SELECT id FROM queue_sessions WHERE station_id=$1 AND status='ACTIVE'`,
		stationID).Scan(&sessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	var checkInID string
	var position int
	err = tx.QueryRow(ctx,
		`SELECT id, sort_key::int FROM queue_check_ins
		 WHERE queue_session_id=$1 AND user_id=$2 AND status='ACTIVE'`,
		sessionID, userID).Scan(&checkInID, &position)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE queue_check_ins SET status='BOARDED', updated_at=now() WHERE id=$1`,
		checkInID); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO queue_position_events
		 (check_in_id, queue_session_id, station_id, user_id, previous_position, new_position, event_type, reason)
		 VALUES ($1,$2,$3,$4,$5,NULL,'BOARDED','Operator confirmed boarding')`,
		checkInID, sessionID, stationID, userID, position); err != nil {
		return 0, err
	}
	return position, nil
}
