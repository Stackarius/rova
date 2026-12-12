package api

import (
	"context"
	"log"
	"time"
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
		 WHERE status='ACTIVE' AND expires_at <= now()`)
	if err != nil {
		log.Printf("maintenance: expire tickets: %v", err)
	} else if n := tag.RowsAffected(); n > 0 {
		log.Printf("maintenance: expired %d ticket(s)", n)
	}

	s.expireStalePendingPayments(ctx)
}
