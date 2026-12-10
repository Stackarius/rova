-- Ticket expiry support.
--
-- Tickets get a validity window. Active tickets past expires_at are treated as
-- EXPIRED by the API (lazily on read, and enforced at validation time).

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

UPDATE tickets
SET expires_at = issued_at + INTERVAL '24 hours'
WHERE expires_at IS NULL;

ALTER TABLE tickets ALTER COLUMN expires_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_expiry ON tickets (status, expires_at);
