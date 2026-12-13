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

func TestRaiseQueueAlertsDeduplicates(t *testing.T) {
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

	userID, stationID, sessionID, checkInID := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
	if _, err := pool.Exec(ctx,
		`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1,'Alert Test',$2,'x','STUDENT')`,
		userID, "alert-"+userID+"@example.test"); err != nil {
		t.Fatalf("user: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO stations (id, name, code) VALUES ($1,'Alert Station',$2)`,
		stationID, "ALERT-"+stationID[:8]); err != nil {
		t.Fatalf("station: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO queue_sessions (id, station_id) VALUES ($1,$2)`, sessionID, stationID); err != nil {
		t.Fatalf("session: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO queue_check_ins (id, queue_session_id, station_id, user_id, sort_key, expires_at)
		 VALUES ($1,$2,$3,$4,2, now() + interval '3 minutes')`,
		checkInID, sessionID, stationID, userID); err != nil {
		t.Fatalf("check-in: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM notifications WHERE user_id=$1`, userID)
		_, _ = pool.Exec(ctx, `DELETE FROM queue_check_ins WHERE id=$1`, checkInID)
		_, _ = pool.Exec(ctx, `DELETE FROM queue_sessions WHERE id=$1`, sessionID)
		_, _ = pool.Exec(ctx, `DELETE FROM stations WHERE id=$1`, stationID)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id=$1`, userID)
	})

	s.raiseQueueAlerts(ctx)
	s.raiseQueueAlerts(ctx)

	var total, high int
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*), COUNT(*) FILTER (WHERE priority='HIGH') FROM notifications WHERE user_id=$1`,
		userID).Scan(&total, &high); err != nil {
		t.Fatalf("count: %v", err)
	}
	if total != 2 || high != 2 {
		t.Fatalf("want 2 HIGH alerts after two sweeps (expiring + near front), got total=%d high=%d", total, high)
	}
}
