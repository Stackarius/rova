package api

import (
	"context"
	"fmt"
	"log"
	"strconv"
	"time"
)

// Wallet funding reconciliation bounds.
const (
	// Only re-verify funding attempts older than this: a payment opened a
	// moment ago is expected to be pending.
	fundingReconcileGrace = 2 * time.Minute
	// Cap provider calls per sweep so a backlog cannot stall maintenance.
	fundingReconcileBatch = 20
	// The sandbox provider never confirms on its own; retire abandoned demo
	// top-ups after this long.
	mockFundingMaxPending = 30 * time.Minute
)

// RunMaintenance sweeps periodic housekeeping tasks until ctx is cancelled:
//   - ACTIVE tickets past their validity window become EXPIRED
//   - PENDING payments stuck beyond the ticket validity window become ABANDONED
//
// It complements the lazy checks done on read, so stale rows get cleaned up
// even when nobody opens the affected screens.
func (s *Server) RunMaintenance(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = 5 * time.Minute
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	s.maintenanceOnce(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.maintenanceOnce(ctx)
		}
	}
}

func (s *Server) maintenanceOnce(parent context.Context) {
	ctx, cancel := context.WithTimeout(parent, 30*time.Second)
	defer cancel()

	tag, err := s.pool.Exec(ctx,
		`UPDATE tickets SET status='EXPIRED', updated_at=now()
		 WHERE status='ACTIVE' AND expires_at IS NOT NULL AND expires_at <= now()`)
	if err != nil {
		log.Printf("maintenance: expire tickets: %v", err)
	} else if n := tag.RowsAffected(); n > 0 {
		log.Printf("maintenance: expired %d ticket(s)", n)
	}

	s.expireStalePendingPayments(ctx)
	s.reconcileWalletFundings(ctx)
	s.raiseQueueAlerts(ctx)
}

// raiseQueueAlerts creates HIGH-priority alerts for riders whose queue spot is
// about to expire or who are near the front. Each alert is deduplicated per
// check-in over a window, so the 5-minute sweep cannot spam a rider.
func (s *Server) raiseQueueAlerts(ctx context.Context) {
	rows, err := s.pool.Query(ctx,
		`SELECT qc.id, qc.user_id, qc.station_id, qc.sort_key::int, st.name,
		        qc.expires_at <= now() + interval '5 minutes' AS expiring,
		        EXISTS(SELECT 1 FROM notifications n
		               WHERE n.user_id=qc.user_id AND n.type='QUEUE_EXPIRING'
		                 AND n.data->>'checkInId'=qc.id::text
		                 AND n.created_at > now() - interval '25 minutes') AS expiry_alerted,
		        EXISTS(SELECT 1 FROM notifications n
		               WHERE n.user_id=qc.user_id AND n.type='QUEUE_NEAR_FRONT'
		                 AND n.data->>'checkInId'=qc.id::text
		                 AND n.created_at > now() - interval '25 minutes') AS front_alerted
		 FROM queue_check_ins qc
		 JOIN stations st ON st.id = qc.station_id
		 WHERE qc.status='ACTIVE'
		   AND (qc.expires_at <= now() + interval '5 minutes' OR qc.sort_key <= 3)
		 ORDER BY qc.expires_at ASC
		 LIMIT 50`)
	if err != nil {
		log.Printf("maintenance: queue alerts: %v", err)
		return
	}
	type rider struct {
		checkInID, userID, stationID, stationName string
		position                                  int
		expiring, expiryAlerted, frontAlerted     bool
	}
	riders := []rider{}
	for rows.Next() {
		var item rider
		if err := rows.Scan(&item.checkInID, &item.userID, &item.stationID, &item.position,
			&item.stationName, &item.expiring, &item.expiryAlerted, &item.frontAlerted); err == nil {
			riders = append(riders, item)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		log.Printf("maintenance: queue alerts: %v", err)
		return
	}

	for _, item := range riders {
		data := map[string]any{
			"checkInId": item.checkInID,
			"stationId": item.stationID,
			"url":       "/app/stations",
		}
		if item.expiring && !item.expiryAlerted {
			s.notifyUserPriority(ctx, item.userID, "QUEUE_EXPIRING",
				"Your queue spot expires soon",
				"Renew to keep your place at "+item.stationName+".",
				"HIGH", data)
		}
		if item.position <= 3 && !item.frontAlerted {
			s.notifyUserPriority(ctx, item.userID, "QUEUE_NEAR_FRONT",
				"You're near the front",
				"You are #"+strconv.Itoa(item.position)+" in line at "+item.stationName+" - get ready to board.",
				"HIGH", data)
		}
	}
}

// reconcileWalletFundings re-verifies wallet top-ups that are still pending.
// Provider confirmation can arrive late - or never, if webhooks are not
// reachable - so the ledger is reconciled against the provider's verify
// endpoint instead of trusting the state captured at creation time.
func (s *Server) reconcileWalletFundings(ctx context.Context) {
	if s.provider.IsMock() {
		// The sandbox provider never confirms by itself: close abandoned demo
		// top-ups so they don't stay pending forever. Balances are untouched.
		tag, err := s.pool.Exec(ctx,
			`UPDATE wallet_transactions SET status='FAILED', updated_at=now()
			 WHERE type='FUNDING' AND status='PENDING' AND created_at < now() - $1::interval`,
			fmt.Sprintf("%d seconds", int(mockFundingMaxPending.Seconds())))
		if err != nil {
			log.Printf("maintenance: expire mock wallet funding: %v", err)
		} else if n := tag.RowsAffected(); n > 0 {
			log.Printf("maintenance: expired %d pending wallet funding(s)", n)
		}
		return
	}

	rows, err := s.pool.Query(ctx,
		`SELECT reference FROM wallet_transactions
		 WHERE type='FUNDING' AND status='PENDING' AND created_at < now() - $1::interval
		 ORDER BY created_at LIMIT $2`,
		fmt.Sprintf("%d seconds", int(fundingReconcileGrace.Seconds())), fundingReconcileBatch)
	if err != nil {
		log.Printf("maintenance: list pending wallet funding: %v", err)
		return
	}
	references := []string{}
	for rows.Next() {
		var reference string
		if err := rows.Scan(&reference); err == nil {
			references = append(references, reference)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		log.Printf("maintenance: list pending wallet funding: %v", err)
		return
	}

	for _, reference := range references {
		_, status, err := s.settleWalletFunding(ctx, reference, "")
		if err != nil {
			log.Printf("maintenance: reconcile wallet funding %s: %v", reference, err)
			continue
		}
		if status != "PENDING" {
			log.Printf("maintenance: wallet funding %s -> %s", reference, status)
		}
	}
}
