-- 0009_ticket_usage_expiry.sql
-- Tickets are consumed by use, not by a timer, by default. expires_at stays
-- for deployments that configure TICKET_VALIDITY_HOURS > 0, so it becomes
-- nullable: NULL means "valid until used".

ALTER TABLE tickets ALTER COLUMN expires_at DROP NOT NULL;
