package wallet_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"rova/api/internal/config"
	"rova/api/internal/database"
	"rova/api/internal/domain"
	"rova/api/internal/wallet"
)

// These tests exercise the ledger against a real Postgres. They skip when no
// database is configured (e.g. the unit-test CI job) and run inside
// rolled-back transactions, except the concurrency test which commits and
// then cleans up.

var pool *pgxpool.Pool

func TestMain(m *testing.M) {
	config.LoadDotEnv("../../../.env", "../../.env", ".env")
	if url := os.Getenv("DATABASE_URL"); url != "" {
		ctx := context.Background()
		if p, err := pgxpool.New(ctx, url); err == nil {
			if err := database.Migrate(ctx, p); err == nil {
				pool = p
			}
		}
	}
	code := m.Run()
	if pool != nil {
		pool.Close()
	}
	os.Exit(code)
}

func dbTx(t *testing.T) (context.Context, pgx.Tx) {
	t.Helper()
	if pool == nil {
		t.Skip("DATABASE_URL not available")
	}
	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	t.Cleanup(func() { _ = tx.Rollback(ctx) })
	return ctx, tx
}

func newUser(t *testing.T, ctx context.Context, tx pgx.Tx) string {
	t.Helper()
	id := uuid.NewString()
	if _, err := tx.Exec(ctx,
		`INSERT INTO users (id, name, email, password_hash, role)
		 VALUES ($1,'Wallet Test',$2,'x','STUDENT')`,
		id, "wallet-test-"+id+"@example.test"); err != nil {
		t.Fatalf("insert user: %v", err)
	}
	return id
}

func TestEnsureCreatesWalletOnce(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)

	first, err := wallet.Ensure(ctx, tx, userID, "NGN")
	if err != nil {
		t.Fatalf("ensure: %v", err)
	}
	second, err := wallet.Ensure(ctx, tx, userID, "NGN")
	if err != nil {
		t.Fatalf("ensure again: %v", err)
	}
	if first.ID != second.ID {
		t.Fatalf("ensure must be idempotent: %s != %s", first.ID, second.ID)
	}
	if first.BalanceKobo != 0 || first.Status != domain.WalletActive || first.Currency != "NGN" {
		t.Fatalf("unexpected new wallet: %+v", first)
	}
}

func TestCreditAndDebitKeepLedgerConsistent(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)
	w, err := wallet.Ensure(ctx, tx, userID, "NGN")
	if err != nil {
		t.Fatalf("ensure: %v", err)
	}

	if err := wallet.Credit(ctx, tx, w.ID, 50000); err != nil {
		t.Fatalf("credit: %v", err)
	}
	if _, err := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-CREDIT-1", Type: domain.WalletAdjustment,
		Direction: domain.WalletCredit, AmountKobo: 50000, Status: domain.WalletSuccessful,
	}); err != nil {
		t.Fatalf("record credit: %v", err)
	}
	if err := wallet.Debit(ctx, tx, w.ID, 15000); err != nil {
		t.Fatalf("debit: %v", err)
	}
	if _, err := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-DEBIT-1", Type: domain.WalletTicketPurchase,
		Direction: domain.WalletDebit, AmountKobo: 15000, Status: domain.WalletSuccessful,
	}); err != nil {
		t.Fatalf("record debit: %v", err)
	}

	cached, ledger, err := wallet.VerifyLedger(ctx, tx, w.ID)
	if err != nil {
		t.Fatalf("verify ledger: %v", err)
	}
	if cached != 35000 || ledger != 35000 {
		t.Fatalf("balance %d must equal ledger %d (want 35000)", cached, ledger)
	}
}

func TestDebitCannotGoNegative(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)
	w, _ := wallet.Ensure(ctx, tx, userID, "NGN")
	if err := wallet.Credit(ctx, tx, w.ID, 1000); err != nil {
		t.Fatalf("credit: %v", err)
	}
	if err := wallet.Debit(ctx, tx, w.ID, 1001); !errors.Is(err, wallet.ErrInsufficientFunds) {
		t.Fatalf("want ErrInsufficientFunds, got %v", err)
	}
	var balance int64
	if err := tx.QueryRow(ctx, `SELECT balance_kobo FROM wallets WHERE id=$1`, w.ID).Scan(&balance); err != nil {
		t.Fatalf("balance: %v", err)
	}
	if balance != 1000 {
		t.Fatalf("failed debit must not change the balance, got %d", balance)
	}
}

func TestSettleFundingCreditsExactlyOnce(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)
	w, _ := wallet.Ensure(ctx, tx, userID, "NGN")
	funding, err := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-FUND-1", Type: domain.WalletFunding,
		Direction: domain.WalletCredit, AmountKobo: 20000, Status: domain.WalletPending,
		Provider: "mock",
	})
	if err != nil {
		t.Fatalf("record funding: %v", err)
	}

	if _, credited, err := wallet.SettleFunding(ctx, tx, funding.Reference); err != nil || !credited {
		t.Fatalf("first settle: credited=%v err=%v", credited, err)
	}
	// A duplicate webhook/verify replay must not credit again.
	if _, credited, err := wallet.SettleFunding(ctx, tx, funding.Reference); err != nil || credited {
		t.Fatalf("replay must not credit: credited=%v err=%v", credited, err)
	}
	cached, ledger, err := wallet.VerifyLedger(ctx, tx, w.ID)
	if err != nil {
		t.Fatalf("verify ledger: %v", err)
	}
	if cached != 20000 || ledger != 20000 {
		t.Fatalf("expected one credit of 20000, got balance=%d ledger=%d", cached, ledger)
	}
}

func TestFailFundingLeavesBalanceUntouched(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)
	w, _ := wallet.Ensure(ctx, tx, userID, "NGN")
	funding, _ := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-FUND-FAIL", Type: domain.WalletFunding,
		Direction: domain.WalletCredit, AmountKobo: 9000, Status: domain.WalletPending,
	})
	failed, err := wallet.FailFunding(ctx, tx, funding.Reference)
	if err != nil || failed.Status != domain.WalletFailed {
		t.Fatalf("fail funding: status=%s err=%v", failed.Status, err)
	}
	cached, _, _ := wallet.VerifyLedger(ctx, tx, w.ID)
	if cached != 0 {
		t.Fatalf("failed funding must not change the balance, got %d", cached)
	}
	// A failed entry may still be settled on a late provider confirmation;
	// that path is covered by TestSettleFundingAfterLateConfirmation.
}

func TestRefundRecordedOnce(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)
	w, _ := wallet.Ensure(ctx, tx, userID, "NGN")

	var priceID, paymentID, ticketID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO ticket_prices (name, amount_kobo) VALUES ('Refund test', 15000) RETURNING id`).
		Scan(&priceID); err != nil {
		t.Fatalf("price: %v", err)
	}
	if err := tx.QueryRow(ctx,
		`INSERT INTO payments (reference, user_id, ticket_price_id, amount_kobo, currency, status, provider)
		 VALUES ($1,$2,$3,15000,'NGN','SUCCESSFUL','wallet') RETURNING id`,
		"TEST-PAY-"+uuid.NewString(), userID, priceID).Scan(&paymentID); err != nil {
		t.Fatalf("payment: %v", err)
	}
	if err := tx.QueryRow(ctx,
		`INSERT INTO tickets (ticket_code, user_id, ticket_price_id, payment_id, price_kobo, currency, status, qr_token, expires_at)
		 VALUES ($1,$2,$3,$4,15000,'NGN','CANCELLED',$5, now() + interval '1 day') RETURNING id`,
		"TEST-"+uuid.NewString()[:8], userID, priceID, paymentID, uuid.NewString()).Scan(&ticketID); err != nil {
		t.Fatalf("ticket: %v", err)
	}

	if err := wallet.Credit(ctx, tx, w.ID, 30000); err != nil {
		t.Fatalf("credit: %v", err)
	}
	if _, err := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-CREDIT-REFUND", Type: domain.WalletAdjustment,
		Direction: domain.WalletCredit, AmountKobo: 30000, Status: domain.WalletSuccessful,
	}); err != nil {
		t.Fatalf("record credit: %v", err)
	}
	if err := wallet.Debit(ctx, tx, w.ID, 15000); err != nil {
		t.Fatalf("debit: %v", err)
	}
	purchase, err := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-PURCHASE-1", Type: domain.WalletTicketPurchase,
		Direction: domain.WalletDebit, AmountKobo: 15000, Status: domain.WalletSuccessful,
		RelatedTicketID: &ticketID,
	})
	if err != nil {
		t.Fatalf("record purchase: %v", err)
	}

	refund, err := wallet.RefundTicketPurchase(ctx, tx, ticketID)
	if err != nil || refund == nil {
		t.Fatalf("first refund: %v %v", refund, err)
	}
	if refund.RelatedTransactionID == nil || *refund.RelatedTransactionID != purchase.ID {
		t.Fatal("refund must link to the original transaction")
	}
	second, err := wallet.RefundTicketPurchase(ctx, tx, ticketID)
	if err != nil {
		t.Fatalf("second refund: %v", err)
	}
	if second != nil {
		t.Fatal("duplicate refund must be prevented")
	}
	cached, ledger, err := wallet.VerifyLedger(ctx, tx, w.ID)
	if err != nil {
		t.Fatalf("verify ledger: %v", err)
	}
	if cached != 30000 || ledger != 30000 {
		t.Fatalf("after refund expected 30000, got balance=%d ledger=%d", cached, ledger)
	}
}

func TestConcurrentDebitsCannotOverspend(t *testing.T) {
	if pool == nil {
		t.Skip("DATABASE_URL not available")
	}
	ctx := context.Background()
	userID := uuid.NewString()
	if _, err := pool.Exec(ctx,
		`INSERT INTO users (id, name, email, password_hash, role)
		 VALUES ($1,'Race Test',$2,'x','STUDENT')`, userID, "wallet-race-"+userID+"@example.test"); err != nil {
		t.Fatalf("user: %v", err)
	}
	var walletID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO wallets (user_id, balance_kobo) VALUES ($1, 10000) RETURNING id`, userID).
		Scan(&walletID); err != nil {
		t.Fatalf("wallet: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM wallet_transactions WHERE wallet_id=$1`, walletID)
		_, _ = pool.Exec(ctx, `DELETE FROM wallets WHERE id=$1`, walletID)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id=$1`, userID)
	})

	results := make(chan error, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			tx, err := pool.Begin(ctx)
			if err != nil {
				results <- err
				return
			}
			defer tx.Rollback(ctx)
			if err := wallet.Debit(ctx, tx, walletID, 8000); err != nil {
				results <- err
				return
			}
			if _, err := wallet.Record(ctx, tx, wallet.Entry{
				WalletID: walletID, Reference: "RACE-" + uuid.NewString(),
				Type: domain.WalletTicketPurchase, Direction: domain.WalletDebit,
				AmountKobo: 8000, Status: domain.WalletSuccessful,
			}); err != nil {
				results <- err
				return
			}
			results <- tx.Commit(ctx)
		}()
	}
	wg.Wait()
	close(results)

	successes, insufficient := 0, 0
	for err := range results {
		switch {
		case err == nil:
			successes++
		case errors.Is(err, wallet.ErrInsufficientFunds):
			insufficient++
		default:
			t.Fatalf("unexpected error: %v", err)
		}
	}
	if successes != 1 || insufficient != 1 {
		t.Fatalf("expected exactly one success and one rejection, got %d/%d", successes, insufficient)
	}
	var balance int64
	if err := pool.QueryRow(ctx, `SELECT balance_kobo FROM wallets WHERE id=$1`, walletID).Scan(&balance); err != nil {
		t.Fatalf("balance: %v", err)
	}
	if balance != 2000 {
		t.Fatalf("expected 2000 remaining, got %d", balance)
	}
}

func TestSettleFundingAfterLateConfirmation(t *testing.T) {
	ctx, tx := dbTx(t)
	userID := newUser(t, ctx, tx)
	w, _ := wallet.Ensure(ctx, tx, userID, "NGN")
	funding, err := wallet.Record(ctx, tx, wallet.Entry{
		WalletID: w.ID, Reference: "TEST-FUND-LATE", Type: domain.WalletFunding,
		Direction: domain.WalletCredit, AmountKobo: 7000, Status: domain.WalletPending,
	})
	if err != nil {
		t.Fatalf("record: %v", err)
	}
	if _, err := wallet.FailFunding(ctx, tx, funding.Reference); err != nil {
		t.Fatalf("fail: %v", err)
	}
	// Novac documents that a failed payment can become successful later; the
	// late confirmation must still credit, exactly once.
	if _, credited, err := wallet.SettleFunding(ctx, tx, funding.Reference); err != nil || !credited {
		t.Fatalf("late confirmation: credited=%v err=%v", credited, err)
	}
	if _, credited, _ := wallet.SettleFunding(ctx, tx, funding.Reference); credited {
		t.Fatal("late confirmation must credit only once")
	}
	if cached, _, _ := wallet.VerifyLedger(ctx, tx, w.ID); cached != 7000 {
		t.Fatalf("expected 7000 credited, got %d", cached)
	}
}
