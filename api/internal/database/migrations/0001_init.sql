-- 0001_init.sql
-- Core schema for OAU Seat.
-- Money is stored in integer kobo (1 NGN = 100 kobo) to avoid float error.

CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('STUDENT','OPERATOR','COORDINATOR','ADMIN')),
    student_id    TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    code        TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS routes (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                  TEXT NOT NULL,
    origin_station_id     UUID NOT NULL REFERENCES stations(id),
    destination_station_id UUID NOT NULL REFERENCES stations(id),
    active                BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ticket_prices (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    amount_kobo BIGINT NOT NULL CHECK (amount_kobo >= 0),
    currency    TEXT NOT NULL DEFAULT 'NGN',
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_number  TEXT NOT NULL UNIQUE,
    capacity             INTEGER NOT NULL CHECK (capacity > 0),
    home_station_id      UUID NOT NULL REFERENCES stations(id),
    current_station_id   UUID NOT NULL REFERENCES stations(id),
    status               TEXT NOT NULL DEFAULT 'AT_HOME_STATION'
                         CHECK (status IN ('AT_HOME_STATION','BOARDING','FULL','IN_TRANSIT','TEMPORARILY_DEPLOYED','RETURNING_HOME','OUT_OF_SERVICE')),
    active_deployment_id UUID,
    last_activity_at     TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS queue_observations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    station_id          UUID NOT NULL REFERENCES stations(id),
    queue_size          INTEGER NOT NULL CHECK (queue_size >= 0),
    source              TEXT NOT NULL CHECK (source IN ('STUDENT','OPERATOR','COORDINATOR','ADMIN')),
    reporter_id         UUID REFERENCES users(id),
    verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED'
                        CHECK (verification_status IN ('UNVERIFIED','VERIFIED','REJECTED')),
    notes               TEXT NOT NULL DEFAULT '',
    observed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_queue_obs_station_time ON queue_observations (station_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS payments (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference          TEXT NOT NULL UNIQUE,
    user_id            UUID NOT NULL REFERENCES users(id),
    ticket_price_id    UUID NOT NULL REFERENCES ticket_prices(id),
    amount_kobo        BIGINT NOT NULL CHECK (amount_kobo >= 0),
    currency           TEXT NOT NULL DEFAULT 'NGN',
    status             TEXT NOT NULL DEFAULT 'PENDING'
                       CHECK (status IN ('PENDING','SUCCESSFUL','FAILED','ABANDONED')),
    provider           TEXT NOT NULL DEFAULT 'mock',
    provider_reference TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    verified_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tickets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_code     TEXT NOT NULL UNIQUE,
    user_id         UUID NOT NULL REFERENCES users(id),
    ticket_price_id UUID NOT NULL REFERENCES ticket_prices(id),
    payment_id      UUID NOT NULL UNIQUE REFERENCES payments(id),
    price_kobo      BIGINT NOT NULL CHECK (price_kobo >= 0),
    currency        TEXT NOT NULL DEFAULT 'NGN',
    status          TEXT NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE','IN_USE','REDEEMED','CANCELLED','EXPIRED')),
    qr_token        TEXT NOT NULL UNIQUE,
    issued_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    redeemed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ticket_validations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id   UUID REFERENCES tickets(id),
    operator_id UUID NOT NULL REFERENCES users(id),
    vehicle_id  UUID NOT NULL REFERENCES vehicles(id),
    station_id  UUID NOT NULL REFERENCES stations(id),
    type        TEXT NOT NULL CHECK (type IN ('BOARDING','DROPOFF')),
    result      TEXT NOT NULL,
    reason      TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_validations_operator ON ticket_validations (operator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS deployments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id      UUID NOT NULL REFERENCES vehicles(id),
    from_station_id UUID NOT NULL REFERENCES stations(id),
    to_station_id   UUID NOT NULL REFERENCES stations(id),
    status          TEXT NOT NULL DEFAULT 'PROPOSED'
                    CHECK (status IN ('PROPOSED','APPROVED','DISPATCHED','SERVING','RETURNING','COMPLETED','REJECTED','CANCELLED')),
    reason          TEXT NOT NULL DEFAULT '',
    proposed_by     UUID NOT NULL REFERENCES users(id),
    approved_by     UUID REFERENCES users(id),
    dispatched_at   TIMESTAMPTZ,
    arrived_at      TIMESTAMPTZ,
    returning_at    TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Enforce at most one active deployment per vehicle at the database level.
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_deployment_per_vehicle
    ON deployments (vehicle_id)
    WHERE status IN ('APPROVED','DISPATCHED','SERVING','RETURNING');

CREATE TABLE IF NOT EXISTS deployment_events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deployment_id UUID NOT NULL REFERENCES deployments(id),
    event_type    TEXT NOT NULL,
    actor_id      UUID REFERENCES users(id),
    notes         TEXT NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_deployment_events ON deployment_events (deployment_id, created_at);

CREATE TABLE IF NOT EXISTS bus_events (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id  UUID NOT NULL REFERENCES vehicles(id),
    event_type  TEXT NOT NULL,
    from_status TEXT,
    to_status   TEXT,
    actor_id    UUID REFERENCES users(id),
    notes       TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id    UUID REFERENCES users(id),
    action      TEXT NOT NULL,
    entity_type TEXT NOT NULL DEFAULT '',
    entity_id   TEXT NOT NULL DEFAULT '',
    metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);
