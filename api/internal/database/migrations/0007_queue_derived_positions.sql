-- 0007_queue_derived_positions.sql
-- Positions become derived: check-ins are ordered by an immutable sort_key and
-- the position is a rank computed at read time, so leaving, expiring or
-- boarding no longer renumbers (and rewrites) every row behind you.
--
-- sort_key is NUMERIC so midpoint insertion between two neighbours is exact
-- and never runs out of precision.

ALTER TABLE queue_check_ins ADD COLUMN IF NOT EXISTS sort_key NUMERIC;
UPDATE queue_check_ins SET sort_key = estimated_position WHERE sort_key IS NULL;
ALTER TABLE queue_check_ins ALTER COLUMN sort_key SET NOT NULL;

DROP INDEX IF EXISTS idx_queue_checkins_session_position;
CREATE INDEX IF NOT EXISTS idx_queue_checkins_session_sort
    ON queue_check_ins (queue_session_id, status, sort_key);

ALTER TABLE queue_check_ins DROP COLUMN IF EXISTS estimated_position;
