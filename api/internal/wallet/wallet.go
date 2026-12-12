// Package wallet implements the ledger-backed mobility wallet.
//
// Invariants:
//   - wallets.balance_kobo only changes together with a wallet_transactions
//     row in the same database transaction.
//   - Ledger rows are never updated to simulate a reversal; refunds are new
//     CREDIT rows linked to the original transaction.
//   - Every mutation runs against a wallet row locked FOR UPDATE or uses a
//     conditional UPDATE that cannot take the balance below zero.
package wallet

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/domain"
)

var (
	ErrNotFound          = errors.New("wallet not found")
	ErrInsufficientFunds = errors.New("insufficient wallet balance")
	ErrNotActive         = errors.New("wallet is not active")
	ErrNotPending        = errors.New("transaction is not pending")
	ErrCurrencyMismatch  = errors.New("wallet currency mismatch")
)

const walletColumns = `id, user_id, currency, status, balance_kobo, created_at, updated_at`

const transactionColumns = `id, wallet_id, reference, type, direction, amount_kobo, currency, status,
	description, provider, COALESCE(provider_reference,''), COALESCE(idempotency_key,''),
	related_ticket_id, related_transaction_id, created_at, updated_at`

func scanWallet(row pgx.Row, w *domain.Wallet) error {
	return row.Scan(&w.ID, &w.UserID, &w.Currency, &w.Status, &w.BalanceKobo, &w.CreatedAt, &w.UpdatedAt)
}

func scanTransaction(row pgx.Row, t *domain.WalletTransaction) error {
	return row.Scan(&t.ID, &t.WalletID, &t.Reference, &t.Type, &t.Direction, &t.AmountKobo,
		&t.Currency, &t.Status, &t.Description, &t.Provider, &t.ProviderReference,
		&t.IdempotencyKey, &t.RelatedTicketID, &t.RelatedTransactionID, &t.CreatedAt, &t.UpdatedAt)
}

// Ensure returns the user's wallet, creating it on first use.
func Ensure(ctx context.Context, tx pgx.Tx, userID, currency string) (domain.Wallet, error) {
	if currency == "" {
		currency = "NGN"
	}
	var w domain.Wallet
	err := scanWallet(tx.QueryRow(ctx,
		`INSERT INTO wallets (user_id, currency) VALUES ($1,$2)
		 ON CONFLICT (user_id) DO UPDATE SET updated_at = wallets.updated_at
		 RETURNING `+walletColumns,
		userID, currency), &w)
	return w, err
}

// LockByUser returns the user's wallet locked FOR UPDATE for a mutation,
// creating it first if needed.
func LockByUser(ctx context.Context, tx pgx.Tx, userID string) (domain.Wallet, error) {
	var w domain.Wallet
	err := scanWallet(tx.QueryRow(ctx,
		`SELECT `+walletColumns+` FROM wallets WHERE user_id=$1 FOR UPDATE`, userID), &w)
	if errors.Is(err, pgx.ErrNoRows) {
		if _, ierr := tx.Exec(ctx, `INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, userID); ierr != nil {
			return w, ierr
		}
		err = scanWallet(tx.QueryRow(ctx,
			`SELECT `+walletColumns+` FROM wallets WHERE user_id=$1 FOR UPDATE`, userID), &w)
	}
	return w, err
}

// LockByID returns a wallet locked FOR UPDATE.
func LockByID(ctx context.Context, tx pgx.Tx, walletID string) (domain.Wallet, error) {
	var w domain.Wallet
	err := scanWallet(tx.QueryRow(ctx,
		`SELECT `+walletColumns+` FROM wallets WHERE id=$1 FOR UPDATE`, walletID), &w)
	if errors.Is(err, pgx.ErrNoRows) {
		return w, ErrNotFound
	}
	return w, err
}

// Credit adds funds. The wallet must be ACTIVE.
func Credit(ctx context.Context, tx pgx.Tx, walletID string, amountKobo int64) error {
	if amountKobo <= 0 {
		return errors.New("credit amount must be positive")
	}
	tag, err := tx.Exec(ctx,
		`UPDATE wallets SET balance_kobo = balance_kobo + $1, updated_at = now()
		 WHERE id=$2 AND status='ACTIVE'`, amountKobo, walletID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrNotActive
	}
	return nil
}

// Debit removes funds atomically. The conditional update makes a negative
// balance impossible even if two requests race past an earlier balance check.
func Debit(ctx context.Context, tx pgx.Tx, walletID string, amountKobo int64) error {
	if amountKobo <= 0 {
		return errors.New("debit amount must be positive")
	}
	tag, err := tx.Exec(ctx,
		`UPDATE wallets SET balance_kobo = balance_kobo - $1, updated_at = now()
		 WHERE id=$2 AND status='ACTIVE' AND balance_kobo >= $1`, amountKobo, walletID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		return nil
	}
	var status string
	var balance int64
	if err := tx.QueryRow(ctx, `SELECT status, balance_kobo FROM wallets WHERE id=$1`, walletID).
		Scan(&status, &balance); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if status != string(domain.WalletActive) {
		return ErrNotActive
	}
	if balance < amountKobo {
		return ErrInsufficientFunds
	}
	return errors.New("wallet debit failed")
}

// Entry describes one ledger row to record.
type Entry struct {
	WalletID             string
	Reference            string
	Type                 domain.WalletTransactionType
	Direction            domain.WalletDirection
	AmountKobo           int64
	Currency             string
	Status               domain.WalletTransactionStatus
	Description          string
	Provider             string
	ProviderReference    string
	IdempotencyKey       string
	RelatedTicketID      *string
	RelatedTransactionID *string
}

// Record inserts an immutable ledger row.
func Record(ctx context.Context, tx pgx.Tx, e Entry) (domain.WalletTransaction, error) {
	if e.Currency == "" {
		e.Currency = "NGN"
	}
	if e.Status == "" {
		e.Status = domain.WalletPending
	}
	var t domain.WalletTransaction
	err := scanTransaction(tx.QueryRow(ctx,
		`INSERT INTO wallet_transactions
		 (wallet_id, reference, type, direction, amount_kobo, currency, status, description,
		  provider, provider_reference, idempotency_key, related_ticket_id, related_transaction_id)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULLIF($10,''),NULLIF($11,''),$12,$13)
		 RETURNING `+transactionColumns,
		e.WalletID, e.Reference, e.Type, e.Direction, e.AmountKobo, e.Currency, e.Status,
		e.Description, e.Provider, e.ProviderReference, e.IdempotencyKey,
		e.RelatedTicketID, e.RelatedTransactionID), &t)
	return t, err
}

// FindByReference loads a ledger row.
func FindByReference(ctx context.Context, tx pgx.Tx, reference string, forUpdate bool) (domain.WalletTransaction, error) {
	q := `SELECT ` + transactionColumns + ` FROM wallet_transactions WHERE reference=$1`
	if forUpdate {
		q += ` FOR UPDATE`
	}
	var t domain.WalletTransaction
	err := scanTransaction(tx.QueryRow(ctx, q, reference), &t)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, ErrNotFound
	}
	return t, err
}

// FindByIdempotencyKey returns a previously recorded entry for a client retry.
func FindByIdempotencyKey(ctx context.Context, tx pgx.Tx, walletID, key string) (domain.WalletTransaction, bool, error) {
	if key == "" {
		return domain.WalletTransaction{}, false, nil
	}
	var t domain.WalletTransaction
	err := scanTransaction(tx.QueryRow(ctx,
		`SELECT `+transactionColumns+` FROM wallet_transactions
		 WHERE wallet_id=$1 AND idempotency_key=$2`, walletID, key), &t)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, false, nil
	}
	return t, err == nil, err
}

// SettleFunding credits a pending FUNDING entry exactly once. The returned
// boolean reports whether this call performed the credit (false on replays).
//
// FAILED entries may still be settled: Novac documents that a failed or
// abandoned payment can become successful later (late confirmation), and the
// status guard under the row lock makes the credit happen at most once.
func SettleFunding(ctx context.Context, tx pgx.Tx, reference string) (domain.WalletTransaction, bool, error) {
	t, err := FindByReference(ctx, tx, reference, true)
	if err != nil {
		return t, false, err
	}
	if t.Status == domain.WalletSuccessful {
		return t, false, nil
	}
	if t.Status != domain.WalletPending && t.Status != domain.WalletFailed {
		return t, false, ErrNotPending
	}
	if t.Type != domain.WalletFunding || t.Direction != domain.WalletCredit {
		return t, false, fmt.Errorf("%w: only funding credits can be settled", ErrNotPending)
	}
	if err := Credit(ctx, tx, t.WalletID, t.AmountKobo); err != nil {
		return t, false, err
	}
	err = tx.QueryRow(ctx,
		`UPDATE wallet_transactions SET status='SUCCESSFUL', updated_at=now()
		 WHERE id=$1 RETURNING status, updated_at`, t.ID).Scan(&t.Status, &t.UpdatedAt)
	return t, err == nil, err
}

// FailFunding marks a pending funding entry as failed without touching balances.
func FailFunding(ctx context.Context, tx pgx.Tx, reference string) (domain.WalletTransaction, error) {
	t, err := FindByReference(ctx, tx, reference, true)
	if err != nil {
		return t, err
	}
	if t.Status != domain.WalletPending {
		return t, nil
	}
	err = tx.QueryRow(ctx,
		`UPDATE wallet_transactions SET status='FAILED', updated_at=now()
		 WHERE id=$1 RETURNING status, updated_at`, t.ID).Scan(&t.Status, &t.UpdatedAt)
	return t, err
}

// RefundTicketPurchase credits back a wallet-funded ticket exactly once.
// It returns nil when the ticket was not bought with the wallet (nothing to
// refund) or was already refunded.
func RefundTicketPurchase(ctx context.Context, tx pgx.Tx, ticketID string) (*domain.WalletTransaction, error) {
	var original domain.WalletTransaction
	err := scanTransaction(tx.QueryRow(ctx,
		`SELECT `+transactionColumns+` FROM wallet_transactions
		 WHERE related_ticket_id=$1 AND type='TICKET_PURCHASE' AND status='SUCCESSFUL'
		 ORDER BY created_at LIMIT 1 FOR UPDATE`, ticketID), &original)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	var existing string
	err = tx.QueryRow(ctx,
		`SELECT id FROM wallet_transactions
		 WHERE related_transaction_id=$1 AND type='REFUND'`, original.ID).Scan(&existing)
	if err == nil {
		return nil, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	if err := Credit(ctx, tx, original.WalletID, original.AmountKobo); err != nil {
		return nil, err
	}
	refund, err := Record(ctx, tx, Entry{
		WalletID:             original.WalletID,
		Reference:            "REFUND-" + original.Reference,
		Type:                 domain.WalletRefund,
		Direction:            domain.WalletCredit,
		AmountKobo:           original.AmountKobo,
		Currency:             original.Currency,
		Status:               domain.WalletSuccessful,
		Description:          "Refund for cancelled ticket",
		Provider:             original.Provider,
		RelatedTicketID:      &ticketID,
		RelatedTransactionID: &original.ID,
	})
	if err != nil {
		return nil, err
	}
	return &refund, nil
}

// VerifyLedger checks that the cached balance equals the ledger sum. Used by
// tests and reconciliation.
func VerifyLedger(ctx context.Context, tx pgx.Tx, walletID string) (cached int64, ledger int64, err error) {
	err = tx.QueryRow(ctx,
		`SELECT
		   (SELECT balance_kobo FROM wallets WHERE id=$1),
		   COALESCE((SELECT SUM(CASE direction WHEN 'CREDIT' THEN amount_kobo ELSE -amount_kobo END)
		             FROM wallet_transactions WHERE wallet_id=$1 AND status='SUCCESSFUL'), 0)`,
		walletID).Scan(&cached, &ledger)
	return cached, ledger, err
}
