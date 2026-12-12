package api

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"rova/api/internal/config"
	"rova/api/internal/database"
	"rova/api/internal/payments"
)

// The reconciliation sweep touches the database, so this test skips when no
// Postgres is configured and cleans up after itself when one is.
func TestReconcileExpiresStaleMockFunding(t *testing.T) {
	config.LoadDotEnv("../../../.env", "../../.env", ".env")
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL not available")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer pool.Close()
	if err := database.Migrate(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	s := New(pool, &config.Config{JWTSecret: "test", JWTTTL: time.Hour, TicketValidity: 24 * time.Hour},
		payments.NewMockProvider())

	userID := uuid.NewString()
	if _, err := pool.Exec(ctx,
		`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1,'Maint Test',$2,'x','STUDENT')`,
		userID, "maint-"+userID+"@example.test"); err != nil {
		t.Fatalf("user: %v", err)
	}
	var walletID string
	if err := pool.QueryRow(ctx, `INSERT INTO wallets (user_id) VALUES ($1) RETURNING id`, userID).
		Scan(&walletID); err != nil {
		t.Fatalf("wallet: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM wallet_transactions WHERE wallet_id=$1`, walletID)
		_, _ = pool.Exec(ctx, `DELETE FROM wallets WHERE id=$1`, walletID)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id=$1`, userID)
	})

	insert := func(age time.Duration) string {
		var id string
		if err := pool.QueryRow(ctx,
			`INSERT INTO wallet_transactions (wallet_id, reference, type, direction, amount_kobo, status, created_at)
			 VALUES ($1,$2,'FUNDING','CREDIT',5000,'PENDING', now() - $3::interval) RETURNING id`,
			walletID, "MAINT-"+uuid.NewString(), age.String()).Scan(&id); err != nil {
			t.Fatalf("funding row: %v", err)
		}
		return id
	}
	stale := insert(time.Hour)
	fresh := insert(time.Minute)

	s.reconcileWalletFundings(ctx)

	var staleStatus, freshStatus string
	if err := pool.QueryRow(ctx, `SELECT status FROM wallet_transactions WHERE id=$1`, stale).Scan(&staleStatus); err != nil {
		t.Fatalf("stale status: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT status FROM wallet_transactions WHERE id=$1`, fresh).Scan(&freshStatus); err != nil {
		t.Fatalf("fresh status: %v", err)
	}
	if staleStatus != "FAILED" {
		t.Fatalf("stale pending funding should be closed, got %s", staleStatus)
	}
	if freshStatus != "PENDING" {
		t.Fatalf("recent funding must stay pending, got %s", freshStatus)
	}
	var balance int64
	if err := pool.QueryRow(ctx, `SELECT balance_kobo FROM wallets WHERE id=$1`, walletID).Scan(&balance); err != nil {
		t.Fatalf("balance: %v", err)
	}
	if balance != 0 {
		t.Fatalf("reconciliation must never change balances, got %d", balance)
	}
}
