-- Queue position intelligence.
-- Sessions represent an operating physical queue at a station.
-- Check-ins are anonymous, estimated, and expire unless renewed.

CREATE TABLE IF NOT EXISTS queue_sessions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    station_id  UUID NOT NULL REFERENCES stations(id),
    status      TEXT NOT NULL DEFAULT 'ACTIVE'
                CHECK (status IN ('ACTIVE','CLOSED')),
    started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_queue_session_per_station
    ON queue_sessions (station_id)
    WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_queue_sessions_station_activity
    ON queue_sessions (station_id, last_activity_at DESC);

CREATE TABLE IF NOT EXISTS queue_check_ins (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    queue_session_id    UUID NOT NULL REFERENCES queue_sessions(id),
    station_id          UUID NOT NULL REFERENCES stations(id),
    user_id             UUID NOT NULL REFERENCES users(id),
    estimated_position  INTEGER NOT NULL CHECK (estimated_position >= 1),
    status              TEXT NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE','LEFT','BOARDED','EXPIRED')),
    joined_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    renewed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at          TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 minutes'),
    position_corrected_at TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_queue_checkin
    ON queue_check_ins (queue_session_id, user_id)
    WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_queue_checkins_session_position
    ON queue_check_ins (queue_session_id, status, estimated_position);
CREATE INDEX IF NOT EXISTS idx_queue_checkins_user_active
    ON queue_check_ins (user_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_queue_checkins_station_active
    ON queue_check_ins (station_id, status, expires_at);

CREATE TABLE IF NOT EXISTS queue_position_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    check_in_id     UUID NOT NULL REFERENCES queue_check_ins(id),
    queue_session_id UUID NOT NULL REFERENCES queue_sessions(id),
    station_id      UUID NOT NULL REFERENCES stations(id),
    user_id         UUID NOT NULL REFERENCES users(id),
    previous_position INTEGER,
    new_position    INTEGER,
    event_type      TEXT NOT NULL CHECK (
        event_type IN ('JOINED','POSITION_CORRECTED','LEFT','BOARDED','EXPIRED','RECALCULATED','RENEWED')
    ),
    reason          TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_queue_position_events_session
    ON queue_position_events (queue_session_id, created_at DESC);
