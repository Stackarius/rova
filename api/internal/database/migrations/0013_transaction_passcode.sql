-- Transaction passcode: a short PIN that authorizes money movement
-- (wallet funding, wallet ticket purchases and checkout initialization).
-- Stored as a bcrypt hash; failed attempts lock the passcode briefly.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS transaction_passcode_hash TEXT,
    ADD COLUMN IF NOT EXISTS transaction_passcode_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS transaction_passcode_failed_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transaction_passcode_locked_until TIMESTAMPTZ;
