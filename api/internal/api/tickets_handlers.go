package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
	"rova/api/internal/wallet"
)

func (s *Server) handleListTicketPrices(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=30")
	u := currentUser(r)
	includeInactive := u.Role == domain.RoleAdmin && r.URL.Query().Get("includeInactive") == "true"

	query := `SELECT id, name, description, amount_kobo, currency, active, created_at FROM ticket_prices`
	if !includeInactive {
		query += ` WHERE active = TRUE`
	}
	query += ` ORDER BY amount_kobo ASC`

	rows, err := s.pool.Query(r.Context(), query)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	prices := []domain.TicketPrice{}
	for rows.Next() {
		var p domain.TicketPrice
		if err := rows.Scan(&p.ID, &p.Name, &p.Description, &p.AmountKobo, &p.Currency, &p.Active, &p.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		prices = append(prices, p)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ticketPrices": prices})
}

func (s *Server) handleListTickets(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	limit := queryInt(r, "limit", 50, 1, 200)

	base := `SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
	                t.currency, t.status, t.qr_token, tp.name, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
	         FROM tickets t JOIN ticket_prices tp ON tp.id = t.ticket_price_id`

	s.expireStaleTickets(r.Context(), u.ID, u.Role == domain.RoleAdmin)
	args := []any{}
	where := ""
	if u.Role == domain.RoleAdmin {
		if uid := r.URL.Query().Get("userId"); uid != "" && validUUID(uid) {
			where = ` WHERE t.user_id=$1`
			args = append(args, uid)
		}
	} else {
		where = ` WHERE t.user_id=$1`
		args = append(args, u.ID)
	}
	args = append(args, limit)
	q := base + where + ` ORDER BY t.created_at DESC LIMIT $` + strconv.Itoa(len(args))

	rows, err := s.pool.Query(r.Context(), q, args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	tickets := []domain.Ticket{}
	for rows.Next() {
		var t domain.Ticket
		if err := scanTicket(rows, &t); err != nil {
			httpx.Error(w, err)
			return
		}
		tickets = append(tickets, t)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"tickets": tickets})
}

func (s *Server) handleGetTicket(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid ticket id"))
		return
	}
	var t domain.Ticket
	_, _ = s.pool.Exec(r.Context(),
		`UPDATE tickets SET status='EXPIRED', updated_at=now()
		 WHERE id=$1 AND status='ACTIVE' AND expires_at IS NOT NULL AND expires_at <= now()`, id)
	err := s.pool.QueryRow(r.Context(),
		`SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
		        t.currency, t.status, t.qr_token, tp.name, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
		 FROM tickets t JOIN ticket_prices tp ON tp.id = t.ticket_price_id
		 WHERE t.id=$1`, id).Scan(
		&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
		&t.Currency, &t.Status, &t.QRToken, &t.TicketType, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("ticket not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if u.Role != domain.RoleAdmin && t.UserID != u.ID {
		httpx.Error(w, httpx.Forbidden("you do not have access to this ticket"))
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ticket": t})
}

// handleCancelTicket lets a student abandon an unused ticket. Once boarded the
// ticket is IN_USE and must be completed at drop-off instead.
func (s *Server) handleCancelTicket(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid ticket id"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var t domain.Ticket
	err = tx.QueryRow(r.Context(),
		`UPDATE tickets SET status='CANCELLED', updated_at=now()
		 WHERE id=$1 AND user_id=$2 AND status='ACTIVE'
		 RETURNING id, ticket_code, user_id, ticket_price_id, payment_id, price_kobo,
		           currency, status, qr_token, issued_at, expires_at, redeemed_at, created_at`,
		id, u.ID).Scan(&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
		&t.Currency, &t.Status, &t.QRToken, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		// Either it isn't theirs, doesn't exist, or is no longer ACTIVE.
		var status string
		checkErr := tx.QueryRow(r.Context(),
			`SELECT status FROM tickets WHERE id=$1 AND user_id=$2`, id, u.ID).Scan(&status)
		if errors.Is(checkErr, pgx.ErrNoRows) {
			httpx.Error(w, httpx.NotFound("ticket not found"))
			return
		}
		if checkErr != nil {
			httpx.Error(w, checkErr)
			return
		}
		httpx.Error(w, httpx.Conflict("only ACTIVE tickets can be cancelled (current: "+status+")"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	// Wallet-funded tickets are refunded with a new CREDIT ledger entry in the
	// same transaction as the cancellation; other payment methods keep their
	// existing (no automatic refund) behaviour.
	refund, err := wallet.RefundTicketPurchase(r.Context(), tx, t.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "ticket.cancel", "ticket", t.ID, nil)
	resp := map[string]any{"ticket": t}
	if refund != nil {
		resp["refund"] = refund
	}
	httpx.JSON(w, http.StatusOK, resp)
}

func scanTicket(row pgx.Row, t *domain.Ticket) error {
	return row.Scan(&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
		&t.Currency, &t.Status, &t.QRToken, &t.TicketType, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
}

// expireStaleTickets lazily flips overdue ACTIVE tickets to EXPIRED so reads
// reflect reality without needing a background worker.
func (s *Server) expireStaleTickets(ctx context.Context, userID string, all bool) {
	if all {
		_, _ = s.pool.Exec(ctx,
			`UPDATE tickets SET status='EXPIRED', updated_at=now()
			 WHERE status='ACTIVE' AND expires_at IS NOT NULL AND expires_at <= now()`)
		return
	}
	_, _ = s.pool.Exec(ctx,
		`UPDATE tickets SET status='EXPIRED', updated_at=now()
		 WHERE status='ACTIVE' AND expires_at IS NOT NULL AND expires_at <= now() AND user_id=$1`, userID)
}

func queryInt(r *http.Request, key string, def, min, max int) int {
	v := r.URL.Query().Get(key)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	if n < min {
		return min
	}
	if n > max {
		return max
	}
	return n
}

func ptrTime(t time.Time) *time.Time { return &t }
