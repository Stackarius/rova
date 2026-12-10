package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
	"oauseat/api/internal/payments"
)

func randomHex(nBytes int) (string, error) {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

type initializePaymentRequest struct {
	TicketPriceID string `json:"ticketPriceId"`
}

func (s *Server) handleInitializePayment(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req initializePaymentRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if !validUUID(req.TicketPriceID) {
		httpx.Error(w, httpx.BadRequest("valid ticketPriceId is required"))
		return
	}

	var price domain.TicketPrice
	err := s.pool.QueryRow(r.Context(),
		`SELECT id, name, description, amount_kobo, currency, active FROM ticket_prices WHERE id=$1`,
		req.TicketPriceID).Scan(&price.ID, &price.Name, &price.Description, &price.AmountKobo, &price.Currency, &price.Active)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("ticket price not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if !price.Active {
		httpx.Error(w, httpx.BadRequest("ticket price is not available for purchase"))
		return
	}

	randPart, err := randomHex(10)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	reference := fmt.Sprintf("OAU-%d-%s", time.Now().Unix(), strings.ToUpper(randPart[:10]))

	var p domain.Payment
	err = s.pool.QueryRow(r.Context(),
		`INSERT INTO payments (reference, user_id, ticket_price_id, amount_kobo, currency, status, provider)
		 VALUES ($1,$2,$3,$4,$5,'PENDING',$6)
		 RETURNING id, reference, user_id, ticket_price_id, amount_kobo, currency, status, provider, created_at, updated_at`,
		reference, u.ID, price.ID, price.AmountKobo, price.Currency, s.provider.Name()).
		Scan(&p.ID, &p.Reference, &p.UserID, &p.TicketPriceID, &p.AmountKobo, &p.Currency, &p.Status, &p.Provider, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		httpx.Error(w, err)
		return
	}

	init, err := s.provider.Initialize(payments.InitRequest{
		Reference:   p.Reference,
		AmountKobo:  p.AmountKobo,
		Currency:    p.Currency,
		Email:       u.Email,
		Description: price.Name,
	})
	if err != nil {
		httpx.Error(w, httpx.NewError(http.StatusBadGateway, "PAYMENT_INIT_FAILED", err.Error()))
		return
	}

	checkoutURL := ""
	if init.IsMock {
		// Prefer the origin the request came from so the link works whether the
		// app is opened via localhost, a LAN IP, or a phone.
		base := strings.TrimRight(s.cfg.PublicWebURL, "/")
		if origin := strings.TrimRight(r.Header.Get("Origin"), "/"); origin != "" {
			base = origin
		}
		checkoutURL = base + "/app/checkout/" + p.Reference
	} else if init.CheckoutURL != "" {
		checkoutURL = init.CheckoutURL
	}

	s.audit(r.Context(), u.ID, "payment.initialize", "payment", p.ID, map[string]any{
		"reference": p.Reference, "amountKobo": p.AmountKobo, "provider": p.Provider, "isMock": init.IsMock,
	})

	httpx.JSON(w, http.StatusCreated, map[string]any{
		"payment":     p,
		"checkout":    init,
		"checkoutUrl": checkoutURL,
	})
}

// handleMockConfirm simulates a successful provider callback for local demos only.
// It is server-authoritative: the backend issues the ticket inside a transaction,
// never based on a frontend "success" flag.
func (s *Server) handleMockConfirm(w http.ResponseWriter, r *http.Request) {
	if !s.provider.IsMock() {
		httpx.Error(w, httpx.Forbidden("mock confirmation is disabled when a real payment provider is configured"))
		return
	}
	u := currentUser(r)
	ref := r.PathValue("reference")

	p, ticket, err := s.completePayment(r.Context(), ref, u.ID, true)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "payment.mock_confirm", "payment", p.ID, map[string]any{"reference": p.Reference})
	httpx.JSON(w, http.StatusOK, map[string]any{"payment": p, "ticket": ticket, "mock": true})
}

func (s *Server) handleVerifyPayment(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	ref := r.PathValue("reference")

	var p domain.Payment
	err := s.pool.QueryRow(r.Context(),
		`SELECT id, reference, user_id, ticket_price_id, amount_kobo, currency, status, provider, created_at, updated_at
		 FROM payments WHERE reference=$1`, ref).
		Scan(&p.ID, &p.Reference, &p.UserID, &p.TicketPriceID, &p.AmountKobo, &p.Currency, &p.Status, &p.Provider, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("payment not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if u.Role != domain.RoleAdmin && p.UserID != u.ID {
		httpx.Error(w, httpx.Forbidden("you do not have access to this payment"))
		return
	}

	// For a real provider, verify server-side and fulfil if successful.
	if p.Status == domain.PaymentPending && !s.provider.IsMock() {
		res, verr := s.provider.Verify(p.Reference)
		if verr != nil {
			httpx.Error(w, httpx.NewError(http.StatusBadGateway, "PAYMENT_VERIFY_FAILED", verr.Error()))
			return
		}
		if payments.Status(res.Status) == payments.StatusSuccessful {
			if res.AmountKobo != 0 && res.AmountKobo != p.AmountKobo {
				httpx.Error(w, httpx.Conflict("payment amount mismatch"))
				return
			}
			if res.Currency != "" && !strings.EqualFold(res.Currency, p.Currency) {
				httpx.Error(w, httpx.Conflict("payment currency mismatch"))
				return
			}
			p, _, err = s.completePayment(r.Context(), p.Reference, p.UserID, true)
			if err != nil {
				httpx.Error(w, err)
				return
			}
		}
	}

	var ticket *domain.Ticket
	var t domain.Ticket
	terr := s.pool.QueryRow(r.Context(),
		`SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
		        t.currency, t.status, t.qr_token, tp.name, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
		 FROM tickets t JOIN ticket_prices tp ON tp.id = t.ticket_price_id
		 WHERE t.payment_id=$1`, p.ID).Scan(
		&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
		&t.Currency, &t.Status, &t.QRToken, &t.TicketType, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
	if terr == nil {
		ticket = &t
	} else if !errors.Is(terr, pgx.ErrNoRows) {
		httpx.Error(w, terr)
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"payment": p, "ticket": ticket, "mock": s.provider.IsMock()})
}

func (s *Server) handleWebhook(w http.ResponseWriter, r *http.Request) {
	body := make([]byte, 0)
	buf := make([]byte, 4096)
	for {
		n, err := r.Body.Read(buf)
		if n > 0 {
			body = append(body, buf[:n]...)
		}
		if err != nil {
			break
		}
		if len(body) > 1<<20 {
			httpx.Error(w, httpx.BadRequest("payload too large"))
			return
		}
	}
	headers := map[string]string{}
	for k := range r.Header {
		headers[strings.ToLower(k)] = r.Header.Get(k)
	}
	reference, err := s.provider.ParseWebhook(headers, body)
	if err != nil {
		httpx.Error(w, httpx.NewError(http.StatusBadRequest, "WEBHOOK_REJECTED", err.Error()))
		return
	}

	var ownerID string
	if err := s.pool.QueryRow(r.Context(), `SELECT user_id FROM payments WHERE reference=$1`, reference).Scan(&ownerID); err != nil {
		httpx.Error(w, httpx.NotFound("payment not found"))
		return
	}

	p, _, err := s.completePayment(r.Context(), reference, ownerID, false)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), "", "payment.webhook", "payment", p.ID, map[string]any{"reference": reference})
	httpx.JSON(w, http.StatusOK, map[string]any{"received": true})
}

// completePayment atomically (1) optionally marks a PENDING payment SUCCESSFUL,
// and (2) issues exactly one ticket for a SUCCESSFUL payment. It is idempotent
// and safe under concurrent retries.
func (s *Server) completePayment(ctx context.Context, reference, ownerID string, markSuccessful bool) (domain.Payment, *domain.Ticket, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return domain.Payment{}, nil, err
	}
	defer tx.Rollback(ctx)

	var p domain.Payment
	err = tx.QueryRow(ctx,
		`SELECT id, reference, user_id, ticket_price_id, amount_kobo, currency, status, provider, created_at, updated_at
		 FROM payments WHERE reference=$1 FOR UPDATE`, reference).
		Scan(&p.ID, &p.Reference, &p.UserID, &p.TicketPriceID, &p.AmountKobo, &p.Currency, &p.Status, &p.Provider, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil, httpx.NotFound("payment not found")
	}
	if err != nil {
		return p, nil, err
	}
	if ownerID != "" && p.UserID != ownerID {
		return p, nil, httpx.Forbidden("payment does not belong to this account")
	}

	if markSuccessful && p.Status == domain.PaymentPending {
		err = tx.QueryRow(ctx,
			`UPDATE payments SET status='SUCCESSFUL', verified_at=now(), updated_at=now(),
			       provider_reference=COALESCE(provider_reference, 'MOCK-'||reference)
			 WHERE id=$1 RETURNING status, updated_at`,
			p.ID).Scan(&p.Status, &p.UpdatedAt)
		if err != nil {
			return p, nil, err
		}
	}

	if p.Status != domain.PaymentSuccessful {
		if err := tx.Commit(ctx); err != nil {
			return p, nil, err
		}
		if markSuccessful {
			return p, nil, httpx.Conflict("payment is not in a payable state: " + string(p.Status))
		}
		return p, nil, nil
	}

	// Return an existing ticket if one was already issued (idempotency).
	var existing domain.Ticket
	err = tx.QueryRow(ctx,
		`SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
		        t.currency, t.status, t.qr_token, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
		 FROM tickets t WHERE t.payment_id=$1`, p.ID).Scan(
		&existing.ID, &existing.TicketCode, &existing.UserID, &existing.TicketPriceID, &existing.PaymentID,
		&existing.PriceKobo, &existing.Currency, &existing.Status, &existing.QRToken, &existing.IssuedAt,
		&existing.ExpiresAt, &existing.RedeemedAt, &existing.CreatedAt)
	if err == nil {
		if err := tx.Commit(ctx); err != nil {
			return p, nil, err
		}
		return p, &existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return p, nil, err
	}

	qrToken, err := randomHex(24)
	if err != nil {
		return p, nil, err
	}
	codeRand, err := randomHex(4)
	if err != nil {
		return p, nil, err
	}
	ticketCode := fmt.Sprintf("OAU-%s-%s", time.Now().Format("060102"), strings.ToUpper(codeRand))
	expiresAt := time.Now().Add(s.cfg.TicketValidity)

	var t domain.Ticket
	err = tx.QueryRow(ctx,
		`INSERT INTO tickets (ticket_code, user_id, ticket_price_id, payment_id, price_kobo, currency, status, qr_token, expires_at)
		 VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$8)
		 RETURNING id, ticket_code, user_id, ticket_price_id, payment_id, price_kobo, currency, status, qr_token, issued_at, expires_at, redeemed_at, created_at`,
		ticketCode, p.UserID, p.TicketPriceID, p.ID, p.AmountKobo, p.Currency, qrToken, expiresAt).
		Scan(&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
			&t.Currency, &t.Status, &t.QRToken, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
	if err != nil {
		return p, nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return p, nil, err
	}
	return p, &t, nil
}
