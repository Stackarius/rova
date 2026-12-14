-- 0012_coordination_recommendations.sql
-- Coordinator intelligence: explainable, evidence-backed recommendations
-- generated from existing queue, transport, fleet and route data.
--
-- The engine only ever writes here. It never changes vehicles, deployments,
-- provider availability or queue records.

CREATE TABLE IF NOT EXISTS coordination_recommendations (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recommendation_type   TEXT NOT NULL CHECK (recommendation_type IN (
                              'INCREASE_CAPACITY',
                              'REVIEW_VEHICLE_ALLOCATION',
                              'INVESTIGATE_SERVICE_DISRUPTION',
                              'REVIEW_ROUTE_COVERAGE',
                              'REQUEST_PROVIDER_UPDATE')),
    priority              TEXT NOT NULL CHECK (priority IN ('CRITICAL','HIGH','MEDIUM','LOW')),
    title                 TEXT NOT NULL,
    description           TEXT NOT NULL,
    suggested_action      TEXT NOT NULL,
    affected_station_id   UUID REFERENCES stations(id) ON DELETE SET NULL,
    affected_route_id     UUID REFERENCES routes(id) ON DELETE SET NULL,
    affected_provider_id  UUID REFERENCES transport_providers(id) ON DELETE SET NULL,
    -- Stable per (type, affected entity). One OPEN row per key is enforced below.
    dedupe_key            TEXT NOT NULL,
    -- A frozen snapshot of what the engine saw when it generated the row, so
    -- the reasoning survives later changes to the underlying data.
    evidence              JSONB NOT NULL DEFAULT '{}'::jsonb,
    confidence            INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
    confidence_level      TEXT NOT NULL CHECK (confidence_level IN ('HIGH','MEDIUM','LOW')),
    status                TEXT NOT NULL DEFAULT 'OPEN'
                          CHECK (status IN ('OPEN','DISMISSED','RESOLVED','EXPIRED')),
    generated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at            TIMESTAMPTZ,
    resolved_at           TIMESTAMPTZ,
    status_changed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    status_note           TEXT NOT NULL DEFAULT ''
);

-- At most one unresolved copy of an issue. History rows (dismissed, resolved,
-- expired) are kept for the recommendation detail view.
CREATE UNIQUE INDEX IF NOT EXISTS uq_coordination_recommendation_open
    ON coordination_recommendations (dedupe_key)
    WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_coordination_recommendations_status
    ON coordination_recommendations (status, priority, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_coordination_recommendations_generated
    ON coordination_recommendations (generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_coordination_recommendations_station
    ON coordination_recommendations (affected_station_id)
    WHERE affected_station_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coordination_recommendations_provider
    ON coordination_recommendations (affected_provider_id)
    WHERE affected_provider_id IS NOT NULL;
