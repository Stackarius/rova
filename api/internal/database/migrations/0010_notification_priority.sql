-- 0010_notification_priority.sql
-- Alert priority decides delivery: HIGH and CRITICAL alerts are pushed to
-- subscribed devices, everything else stays in the in-app feed.

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'NORMAL'
    CHECK (priority IN ('LOW','NORMAL','HIGH','CRITICAL'));

CREATE INDEX IF NOT EXISTS idx_notifications_user_priority
    ON notifications (user_id, priority, created_at DESC);
