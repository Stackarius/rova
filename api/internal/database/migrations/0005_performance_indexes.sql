-- 0005_performance_indexes.sql
-- Indexes for hot read paths, queue polling and background sweeps.
-- Every index targets a query that actually runs in the API.

-- Fleet views, allocation and queue-live all filter vehicles by station.
CREATE INDEX IF NOT EXISTS idx_vehicles_current_station
    ON vehicles (current_station_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_active_deployment
    ON vehicles (active_deployment_id)
    WHERE active_deployment_id IS NOT NULL;

-- Spacing calibration counts BOARDED events per station over a time window;
-- this runs on every live-queue poll.
CREATE INDEX IF NOT EXISTS idx_queue_position_events_station_time
    ON queue_position_events (station_id, event_type, created_at DESC);

-- Maintenance sweeps and lazy expiry filter on status + time.
CREATE INDEX IF NOT EXISTS idx_tickets_status_expires
    ON tickets (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_payments_status_created
    ON payments (status, created_at);

-- Deployment listings and per-station lookups.
CREATE INDEX IF NOT EXISTS idx_deployments_status_created
    ON deployments (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deployments_to_station
    ON deployments (to_station_id, status);
CREATE INDEX IF NOT EXISTS idx_deployments_from_station
    ON deployments (from_station_id, status);

-- Validation history per ticket and bus event history per vehicle.
CREATE INDEX IF NOT EXISTS idx_ticket_validations_ticket
    ON ticket_validations (ticket_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bus_events_vehicle
    ON bus_events (vehicle_id, created_at DESC);
