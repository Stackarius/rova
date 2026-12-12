-- 0006_wallet.sql
-- Mobility wallet: an internal, ledger-backed balance.
--
-- wallets.balance_kobo is a cache of the ledger for locking and fast reads.
-- It is only ever changed together with an immutable wallet_transactions row
-- inside the same database transaction (see internal/wallet).

CREATE TABLE IF NOT EXISTS wallets (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL UNIQUE REFERENCES users(id),
    currency     TEXT NOT NULL DEFAULT 'NGN',
    status       TEXT NOT NULL DEFAULT 'ACTIVE'
                 CHECK (status IN ('ACTIVE','FROZEN','CLOSED')),
    balance_kobo BIGINT NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id              UUID NOT NULL REFERENCES wallets(id),
    reference              TEXT NOT NULL UNIQUE,
    type                   TEXT NOT NULL
                           CHECK (type IN ('FUNDING','TICKET_PURCHASE','REFUND','ADJUSTMENT')),
    direction              TEXT NOT NULL CHECK (direction IN ('CREDIT','DEBIT')),
    amount_kobo            BIGINT NOT NULL CHECK (amount_kobo > 0),
    currency               TEXT NOT NULL DEFAULT 'NGN',
    status                 TEXT NOT NULL DEFAULT 'PENDING'
                           CHECK (status IN ('PENDING','SUCCESSFUL','FAILED','REVERSED')),
    description            TEXT NOT NULL DEFAULT '',
    provider               TEXT NOT NULL DEFAULT '',
    provider_reference     TEXT,
    idempotency_key        TEXT,
    related_ticket_id      UUID REFERENCES tickets(id),
    related_transaction_id UUID REFERENCES wallet_transactions(id),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_wallet_time
    ON wallet_transactions (wallet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_status
    ON wallet_transactions (status, created_at);
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_ticket
    ON wallet_transactions (related_ticket_id)
    WHERE related_ticket_id IS NOT NULL;

-- A refund may reference its original transaction at most once.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_refund_per_transaction
    ON wallet_transactions (related_transaction_id)
    WHERE type = 'REFUND';

-- Retried purchase requests carrying the same client key resolve to one debit.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_idempotency
    ON wallet_transactions (wallet_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- Provider callbacks can only attach one funding row per provider reference.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_provider_reference
    ON wallet_transactions (provider, provider_reference)
    WHERE provider_reference IS NOT NULL;
