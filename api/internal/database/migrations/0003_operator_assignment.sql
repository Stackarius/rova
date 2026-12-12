-- Operator shift assignment.
--
-- An operator checks in against one bus and one station per shift. Storing it
-- server-side (instead of only on the device) lets a coordinator see who is
-- manning which bus and keeps the scanner honest across devices.

CREATE TABLE IF NOT EXISTS operator_assignments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    operator_id UUID NOT NULL UNIQUE REFERENCES users(id),
    vehicle_id  UUID NOT NULL REFERENCES vehicles(id),
    station_id  UUID NOT NULL REFERENCES stations(id),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
