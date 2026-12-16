package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
	"rova/api/internal/payments"
)

func randomHex(nBytes int) (string, error) {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// clientIP returns the caller's address. X-Forwarded-For is honoured first
// because the API is commonly deployed behind a reverse proxy; only run behind
// a proxy you control, otherwise the header is spoofable.
func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if first := strings.TrimSpace(strings.Split(xff, ",")[0]); first != "" {
			return first
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

type initializePaymentRequest struct {
	TicketPriceID string `json:"ticketPriceId"`
	Passcode      string `json:"passcode"`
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
	if !s.requireTransactionPasscode(w, r, req.Passcode) {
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
	reference := fmt.Sprintf("ROVA-%d-%s", time.Now().Unix(), strings.ToUpper(randPart[:10]))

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

	// The provider redirects the customer back to our checkout screen, which
	// polls the verify endpoint until the payment resolves.
	webBase := strings.TrimRight(s.cfg.PublicWebURL, "/")
	if origin := strings.TrimRight(r.Header.Get("Origin"), "/"); origin != "" {
		webBase = origin
	}

	init, err := s.provider.Initialize(r.Context(), payments.InitRequest{
		Reference:    p.Reference,
		AmountKobo:   p.AmountKobo,
		Currency:     p.Currency,
		Email:        u.Email,
		CustomerName: u.Name,
		Description:  price.Name,
		RedirectURL:  webBase + "/app/checkout/" + p.Reference,
	})
	if err != nil {
		httpx.Error(w, httpx.NewError(http.StatusBadGateway, "PAYMENT_INIT_FAILED", err.Error()))
		return
	}

	// Persist the provider's own reference when it gives us one, so support and
	// reconciliation can match our rows against the gateway's dashboard.
	if init.ProviderReference != "" {
		_, _ = s.pool.Exec(r.Context(),
			`UPDATE payments SET provider_reference=$1, updated_at=now() WHERE id=$2`,
			init.ProviderReference, p.ID)
		p.ProviderReference = init.ProviderReference
	}

	checkoutURL := ""
	if init.IsMock {
		// Prefer the origin the request came from so the link works whether the
		// app is opened via localhost, a LAN IP, or a phone.
		checkoutURL = webBase + "/app/checkout/" + p.Reference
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

	// Opportunistically tidy abandoned checkouts on read; cheap and keeps the
	// demo database honest without a background worker.
	s.expireStalePendingPayments(r.Context())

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
		res, verr := s.provider.Verify(r.Context(), p.Reference)
		if verr != nil {
			httpx.Error(w, httpx.NewError(http.StatusBadGateway, "PAYMENT_VERIFY_FAILED", verr.Error()))
			return
		}
		switch payments.Status(res.Status) {
		case payments.StatusSuccessful:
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
		case payments.StatusFailed:
			p, err = s.closePayment(r.Context(), p, domain.PaymentFailed)
			if err != nil {
				httpx.Error(w, err)
				return
			}
		case payments.StatusAbandoned:
			p, err = s.closePayment(r.Context(), p, domain.PaymentAbandoned)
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
	// Bound the read: webhook payloads are small and this endpoint is public.
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		httpx.Error(w, httpx.BadRequest("could not read payload"))
		return
	}
	headers := map[string]string{}
	for k := range r.Header {
		headers[strings.ToLower(k)] = r.Header.Get(k)
	}
	reference, err := s.provider.ParseWebhook(clientIP(r), headers, body)
	if err != nil {
		httpx.Error(w, httpx.NewError(http.StatusBadRequest, "WEBHOOK_REJECTED", err.Error()))
		return
	}

	var current domain.Payment
	err = s.pool.QueryRow(r.Context(),
		`SELECT id, reference, user_id, ticket_price_id, amount_kobo, currency, status, provider, created_at, updated_at
		 FROM payments WHERE reference=$1`, reference).
		Scan(&current.ID, &current.Reference, &current.UserID, &current.TicketPriceID, &current.AmountKobo,
			&current.Currency, &current.Status, &current.Provider, &current.CreatedAt, &current.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		// Novac callbacks also carry wallet top-up references; those are
		// re-verified server-side before any credit.
		if s.webhookWalletFunding(w, r, reference) {
			return
		}
		httpx.Error(w, httpx.NotFound("payment not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	// The webhook only tells us *which* payment changed. The provider's verify
	// endpoint stays the source of truth for status, amount and currency, so a
	// forged or replayed callback cannot mint a ticket on its own.
	res, verr := s.provider.Verify(r.Context(), reference)
	if verr != nil {
		httpx.Error(w, httpx.NewError(http.StatusBadGateway, "PAYMENT_VERIFY_FAILED", verr.Error()))
		return
	}
	var p domain.Payment
	switch payments.Status(res.Status) {
	case payments.StatusSuccessful:
		if res.AmountKobo != 0 && res.AmountKobo != current.AmountKobo {
			httpx.Error(w, httpx.Conflict("payment amount mismatch"))
			return
		}
		if res.Currency != "" && !strings.EqualFold(res.Currency, current.Currency) {
			httpx.Error(w, httpx.Conflict("payment currency mismatch"))
			return
		}
		p, _, err = s.completePayment(r.Context(), reference, current.UserID, true)
	case payments.StatusFailed, payments.StatusAbandoned:
		target := domain.PaymentFailed
		if payments.Status(res.Status) == payments.StatusAbandoned {
			target = domain.PaymentAbandoned
		}
		p, err = s.closePayment(r.Context(), current, target)
	default:
		// Pending or unknown status: acknowledge without changing anything.
		httpx.JSON(w, http.StatusOK, map[string]any{"received": true, "status": res.Status})
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), "", "payment.webhook", "payment", p.ID, map[string]any{"reference": reference, "status": res.Status})
	httpx.JSON(w, http.StatusOK, map[string]any{"received": true, "status": res.Status})
}

// closePayment moves a still-pending payment to a terminal failure state. It is
// a no-op (returns the current row) if the payment already left PENDING, so a
// race with a late success webhook can never downgrade a paid payment.
func (s *Server) closePayment(ctx context.Context, p domain.Payment, status domain.PaymentStatus) (domain.Payment, error) {
	err := s.pool.QueryRow(ctx,
		`UPDATE payments SET status=$1, updated_at=now()
		 WHERE id=$2 AND status='PENDING'
		 RETURNING status, updated_at`, status, p.ID).Scan(&p.Status, &p.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil
	}
	return p, err
}

// expireStalePendingPayments abandons pending payments older than the given age
// so the checkout screen stops waiting on checkouts the user never finished.
func (s *Server) expireStalePendingPayments(ctx context.Context) {
	maxAge := s.cfg.TicketValidity
	if maxAge < time.Hour {
		maxAge = time.Hour
	}
	_, _ = s.pool.Exec(ctx,
		`UPDATE payments SET status='ABANDONED', updated_at=now()
		 WHERE status='PENDING' AND created_at < now() - $1::interval`,
		fmt.Sprintf("%d seconds", int(maxAge.Seconds())))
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
		// A real provider's reference is stored at initialize time; only the
		// mock path needs to synthesise one here.
		providerRef := "MOCK-" + reference
		if p.Provider != "" && p.Provider != "mock" && p.ProviderReference != "" {
			providerRef = p.ProviderReference
		}
		err = tx.QueryRow(ctx,
			`UPDATE payments SET status='SUCCESSFUL', verified_at=now(), updated_at=now(),
			       provider_reference=COALESCE(provider_reference, $2)
			 WHERE id=$1 RETURNING status, updated_at`,
			p.ID, providerRef).Scan(&p.Status, &p.UpdatedAt)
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
	t, err := issueTicketTx(ctx, tx, p, s.cfg.TicketValidity)
	if err != nil {
		return p, nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return p, nil, err
	}
	return p, &t, nil
}

// issueTicketTx returns the ticket for a SUCCESSFUL payment, creating it exactly
// once. It must run inside a transaction that already holds the payment row, so
// concurrent callers cannot issue two tickets for one payment.
func issueTicketTx(ctx context.Context, tx pgx.Tx, p domain.Payment, validity time.Duration) (domain.Ticket, error) {
	var existing domain.Ticket
	err := tx.QueryRow(ctx,
		`SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
		        t.currency, t.status, t.qr_token, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
		 FROM tickets t WHERE t.payment_id=$1`, p.ID).Scan(
		&existing.ID, &existing.TicketCode, &existing.UserID, &existing.TicketPriceID, &existing.PaymentID,
		&existing.PriceKobo, &existing.Currency, &existing.Status, &existing.QRToken, &existing.IssuedAt,
		&existing.ExpiresAt, &existing.RedeemedAt, &existing.CreatedAt)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return existing, err
	}

	qrToken, err := randomHex(24)
	if err != nil {
		return existing, err
	}
	codeRand, err := randomHex(4)
	if err != nil {
		return existing, err
	}
	ticketCode := fmt.Sprintf("ROVA-%s-%s", time.Now().Format("060102"), strings.ToUpper(codeRand))
	// A non-positive validity means the ticket is consumed by use, not time.
	var expiresAt *time.Time
	if validity > 0 {
		at := time.Now().Add(validity)
		expiresAt = &at
	}

	var t domain.Ticket
	err = tx.QueryRow(ctx,
		`INSERT INTO tickets (ticket_code, user_id, ticket_price_id, payment_id, price_kobo, currency, status, qr_token, expires_at)
		 VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$8)
		 RETURNING id, ticket_code, user_id, ticket_price_id, payment_id, price_kobo, currency, status, qr_token, issued_at, expires_at, redeemed_at, created_at`,
		ticketCode, p.UserID, p.TicketPriceID, p.ID, p.AmountKobo, p.Currency, qrToken, expiresAt).
		Scan(&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
			&t.Currency, &t.Status, &t.QRToken, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
	return t, err
}
