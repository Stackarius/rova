package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
	"rova/api/internal/payments"
	"rova/api/internal/wallet"
)

func (s *Server) walletCurrency() string { return "NGN" }

// walletLimits returns the configured funding bounds in kobo.
func (s *Server) walletLimits() (int64, int64) {
	min, max := int64(10000), int64(5000000)
	if s.cfg != nil {
		if s.cfg.WalletMinFundingKobo > 0 {
			min = s.cfg.WalletMinFundingKobo
		}
		if s.cfg.WalletMaxFundingKobo >= min {
			max = s.cfg.WalletMaxFundingKobo
		}
	}
	return min, max
}

func newWalletReference() (string, error) {
	randPart, err := randomHex(10)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("WALLET-%d-%s", time.Now().Unix(), strings.ToUpper(randPart[:10])), nil
}

func (s *Server) webBase(r *http.Request) string {
	base := strings.TrimRight(s.cfg.PublicWebURL, "/")
	if origin := strings.TrimRight(r.Header.Get("Origin"), "/"); origin != "" {
		base = origin
	}
	return base
}

func (s *Server) handleGetWallet(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	walletRow, err := wallet.Ensure(r.Context(), tx, u.ID, s.walletCurrency())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	rows, err := tx.Query(r.Context(),
		`SELECT `+walletTransactionColumns+` FROM wallet_transactions
		 WHERE wallet_id=$1 ORDER BY created_at DESC LIMIT 5`, walletRow.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	recent, err := scanWalletTransactions(rows)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	min, max := s.walletLimits()
	httpx.JSON(w, http.StatusOK, map[string]any{
		"wallet":             walletRow,
		"recentTransactions": recent,
		"limits":             map[string]any{"minFundingKobo": min, "maxFundingKobo": max},
	})
}

func (s *Server) handleListWalletTransactions(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	limit := queryInt(r, "limit", 25, 1, 100)
	offset := queryInt(r, "offset", 0, 0, 1_000_000)

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	walletRow, err := wallet.Ensure(r.Context(), tx, u.ID, s.walletCurrency())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	rows, err := tx.Query(r.Context(),
		`SELECT `+walletTransactionColumns+` FROM wallet_transactions
		 WHERE wallet_id=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
		walletRow.ID, limit+1, offset)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	list, err := scanWalletTransactions(rows)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	hasMore := len(list) > limit
	if hasMore {
		list = list[:limit]
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"transactions": list,
		"wallet":       walletRow,
		"limit":        limit,
		"offset":       offset,
		"hasMore":      hasMore,
	})
}

func (s *Server) handleGetWalletTransaction(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid transaction id"))
		return
	}
	var t domain.WalletTransaction
	err := scanWalletTransaction(s.pool.QueryRow(r.Context(),
		`SELECT `+walletTransactionColumns+` FROM wallet_transactions
		 WHERE id=$1 AND wallet_id IN (SELECT id FROM wallets WHERE user_id=$2)`, id, u.ID), &t)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("wallet transaction not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	resp := map[string]any{"transaction": t}
	if t.RelatedTicketID != nil {
		var ticketCode string
		if err := s.pool.QueryRow(r.Context(), `SELECT ticket_code FROM tickets WHERE id=$1`, *t.RelatedTicketID).Scan(&ticketCode); err == nil {
			resp["ticketCode"] = ticketCode
		}
	}
	httpx.JSON(w, http.StatusOK, resp)
}

type fundWalletRequest struct {
	AmountKobo int64  `json:"amountKobo"`
	Passcode   string `json:"passcode"`
}

func (s *Server) handleFundWallet(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req fundWalletRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	min, max := s.walletLimits()
	if req.AmountKobo < min || req.AmountKobo > max {
		httpx.Error(w, httpx.BadRequest(fmt.Sprintf(
			"amount must be between ₦%.0f and ₦%.0f", float64(min)/100, float64(max)/100)))
		return
	}
	if !s.requireTransactionPasscode(w, r, req.Passcode) {
		return
	}

	reference, err := newWalletReference()
	if err != nil {
		httpx.Error(w, err)
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	walletRow, err := wallet.Ensure(r.Context(), tx, u.ID, s.walletCurrency())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	funding, err := wallet.Record(r.Context(), tx, wallet.Entry{
		WalletID:    walletRow.ID,
		Reference:   reference,
		Type:        domain.WalletFunding,
		Direction:   domain.WalletCredit,
		AmountKobo:  req.AmountKobo,
		Currency:    walletRow.Currency,
		Status:      domain.WalletPending,
		Description: "Wallet top-up",
		Provider:    s.provider.Name(),
	})
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}

	resultURL := s.webBase(r) + "/app/wallet/fund/result?reference=" + url.QueryEscape(reference)
	init, err := s.provider.Initialize(r.Context(), payments.InitRequest{
		Reference:    reference,
		AmountKobo:   req.AmountKobo,
		Currency:     walletRow.Currency,
		Email:        u.Email,
		CustomerName: u.Name,
		Description:  "ROVA wallet top-up",
		RedirectURL:  resultURL,
	})
	if err != nil {
		_, _ = s.pool.Exec(r.Context(),
			`UPDATE wallet_transactions SET status='FAILED', updated_at=now() WHERE id=$1`, funding.ID)
		httpx.Error(w, httpx.NewError(http.StatusBadGateway, "WALLET_FUNDING_FAILED", err.Error()))
		return
	}
	if init.ProviderReference != "" {
		_, _ = s.pool.Exec(r.Context(),
			`UPDATE wallet_transactions SET provider_reference=$1, updated_at=now() WHERE id=$2`,
			init.ProviderReference, funding.ID)
		funding.ProviderReference = init.ProviderReference
	}

	checkoutURL := resultURL
	if !init.IsMock && init.CheckoutURL != "" {
		checkoutURL = init.CheckoutURL
	}
	s.audit(r.Context(), u.ID, "wallet.fund_initialize", "wallet_transaction", funding.ID,
		map[string]any{"reference": reference, "amountKobo": req.AmountKobo, "isMock": init.IsMock})

	httpx.JSON(w, http.StatusCreated, map[string]any{
		"transaction": funding,
		"checkoutUrl": checkoutURL,
		"isMock":      init.IsMock,
	})
}

type verifyFundingRequest struct {
	Reference string `json:"reference"`
}

func (s *Server) handleVerifyWalletFunding(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req verifyFundingRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if strings.TrimSpace(req.Reference) == "" {
		httpx.Error(w, httpx.BadRequest("reference is required"))
		return
	}
	t, providerStatus, err := s.settleWalletFunding(r.Context(), req.Reference, u.ID)
	if errors.Is(err, wallet.ErrNotFound) {
		httpx.Error(w, httpx.NotFound("funding transaction not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"transaction":    t,
		"providerStatus": providerStatus,
		"mock":           s.provider.IsMock(),
	})
}

func (s *Server) handleMockConfirmWalletFunding(w http.ResponseWriter, r *http.Request) {
	if !s.provider.IsMock() {
		httpx.Error(w, httpx.Forbidden("mock confirmation is disabled when a real payment provider is configured"))
		return
	}
	u := currentUser(r)
	var req verifyFundingRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	t, err := wallet.FindByReference(r.Context(), tx, req.Reference, true)
	if errors.Is(err, wallet.ErrNotFound) {
		httpx.Error(w, httpx.NotFound("funding transaction not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	owner, err := walletOwner(r.Context(), tx, t.WalletID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if owner != u.ID {
		httpx.Error(w, httpx.Forbidden("funding transaction does not belong to this account"))
		return
	}
	t, credited, err := wallet.SettleFunding(r.Context(), tx, req.Reference)
	if err != nil && !errors.Is(err, wallet.ErrNotPending) {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}
	if credited {
		s.notifyFundingCredited(r.Context(), t)
	}
	s.audit(r.Context(), u.ID, "wallet.mock_funding", "wallet_transaction", t.ID, map[string]any{"reference": t.Reference})
	httpx.JSON(w, http.StatusOK, map[string]any{"transaction": t, "mock": true})
}

type walletTicketPurchaseRequest struct {
	TicketPriceID  string `json:"ticketPriceId"`
	IdempotencyKey string `json:"idempotencyKey"`
	Passcode       string `json:"passcode"`
}

func (s *Server) handleWalletTicketPurchase(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req walletTicketPurchaseRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if !validUUID(req.TicketPriceID) {
		httpx.Error(w, httpx.BadRequest("valid ticketPriceId is required"))
		return
	}
	if len(req.IdempotencyKey) > 128 {
		httpx.Error(w, httpx.BadRequest("idempotencyKey is too long"))
		return
	}
	if !s.requireTransactionPasscode(w, r, req.Passcode) {
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var price domain.TicketPrice
	err = tx.QueryRow(r.Context(),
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

	walletRow, err := wallet.LockByUser(r.Context(), tx, u.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if walletRow.Currency != price.Currency {
		httpx.Error(w, httpx.Conflict("wallet currency does not match the ticket price"))
		return
	}

	// A retried request with the same client key returns the original result.
	if prior, found, err := wallet.FindByIdempotencyKey(r.Context(), tx, walletRow.ID, req.IdempotencyKey); err != nil {
		httpx.Error(w, err)
		return
	} else if found {
		var ticket *domain.Ticket
		if prior.RelatedTicketID != nil {
			t, err := loadTicketTx(r.Context(), tx, *prior.RelatedTicketID)
			if err != nil {
				httpx.Error(w, err)
				return
			}
			ticket = &t
		}
		if err := tx.Commit(r.Context()); err != nil {
			httpx.Error(w, err)
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{
			"transaction":      prior,
			"ticket":           ticket,
			"wallet":           walletRow,
			"replayed":         true,
			"idempotentReplay": true,
		})
		return
	}

	if err := wallet.Debit(r.Context(), tx, walletRow.ID, price.AmountKobo); err != nil {
		if errors.Is(err, wallet.ErrInsufficientFunds) {
			httpx.Error(w, httpx.NewError(http.StatusPaymentRequired, "INSUFFICIENT_WALLET_BALANCE",
				"insufficient wallet balance; fund your wallet to continue"))
			return
		}
		httpx.Error(w, err)
		return
	}
	walletRow.BalanceKobo -= price.AmountKobo

	reference, err := newWalletReference()
	if err != nil {
		httpx.Error(w, err)
		return
	}
	var payment domain.Payment
	err = tx.QueryRow(r.Context(),
		`INSERT INTO payments (reference, user_id, ticket_price_id, amount_kobo, currency, status, provider, provider_reference, verified_at)
		 VALUES ($1,$2,$3,$4,$5,'SUCCESSFUL','wallet',$1,now())
		 RETURNING id, reference, user_id, ticket_price_id, amount_kobo, currency, status, provider, created_at, updated_at`,
		reference, u.ID, price.ID, price.AmountKobo, price.Currency).
		Scan(&payment.ID, &payment.Reference, &payment.UserID, &payment.TicketPriceID, &payment.AmountKobo,
			&payment.Currency, &payment.Status, &payment.Provider, &payment.CreatedAt, &payment.UpdatedAt)
	if err != nil {
		httpx.Error(w, err)
		return
	}

	ticket, err := issueTicketTx(r.Context(), tx, payment, s.cfg.TicketValidity)
	if err != nil {
		httpx.Error(w, err)
		return
	}

	txn, err := wallet.Record(r.Context(), tx, wallet.Entry{
		WalletID:        walletRow.ID,
		Reference:       reference,
		Type:            domain.WalletTicketPurchase,
		Direction:       domain.WalletDebit,
		AmountKobo:      price.AmountKobo,
		Currency:        price.Currency,
		Status:          domain.WalletSuccessful,
		Description:     "Ticket purchase: " + price.Name,
		Provider:        "wallet",
		IdempotencyKey:  req.IdempotencyKey,
		RelatedTicketID: &ticket.ID,
	})
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}

	s.notifyUser(r.Context(), u.ID, "TICKET_PURCHASED", "Ticket purchased",
		price.Name+" ticket is ready - open it to board.",
		map[string]any{"url": "/app/ticket/" + ticket.ID, "ticketId": ticket.ID})
	s.audit(r.Context(), u.ID, "wallet.ticket_purchase", "wallet_transaction", txn.ID,
		map[string]any{"reference": txn.Reference, "ticketId": ticket.ID, "amountKobo": price.AmountKobo})

	httpx.JSON(w, http.StatusCreated, map[string]any{
		"transaction": txn,
		"ticket":      ticket,
		"wallet":      walletRow,
	})
}

// settleWalletFunding verifies a funding reference with the provider and
// credits the wallet exactly once. ownerID may be empty for provider callbacks.
func (s *Server) settleWalletFunding(ctx context.Context, reference, ownerID string) (domain.WalletTransaction, string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return domain.WalletTransaction{}, "", err
	}
	defer tx.Rollback(ctx)

	t, err := wallet.FindByReference(ctx, tx, reference, true)
	if err != nil {
		return t, "", err
	}
	if ownerID != "" {
		owner, err := walletOwner(ctx, tx, t.WalletID)
		if err != nil {
			return t, "", err
		}
		if owner != ownerID {
			return t, "", httpx.Forbidden("funding transaction does not belong to this account")
		}
	}
	if t.Status != domain.WalletPending {
		if err := tx.Commit(ctx); err != nil {
			return t, "", err
		}
		return t, string(t.Status), nil
	}
	if s.provider.IsMock() {
		if err := tx.Commit(ctx); err != nil {
			return t, "", err
		}
		return t, "PENDING", nil
	}

	// The provider's verify endpoint is the source of truth; the amount and
	// currency must match what we asked for before any balance moves.
	res, err := s.provider.Verify(ctx, reference)
	if err != nil {
		return t, "", httpx.NewError(http.StatusBadGateway, "WALLET_VERIFY_FAILED", err.Error())
	}
	if res.AmountKobo != 0 && res.AmountKobo != t.AmountKobo {
		return t, "", httpx.Conflict("funding amount mismatch")
	}
	if res.Currency != "" && !strings.EqualFold(res.Currency, t.Currency) {
		return t, "", httpx.Conflict("funding currency mismatch")
	}
	credited := false
	switch payments.Status(res.Status) {
	case payments.StatusSuccessful:
		t, credited, err = wallet.SettleFunding(ctx, tx, reference)
	case payments.StatusFailed, payments.StatusAbandoned:
		t, err = wallet.FailFunding(ctx, tx, reference)
	default:
		err = nil
	}
	if err != nil {
		return t, "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return t, "", err
	}
	if credited {
		s.notifyFundingCredited(ctx, t)
	}
	return t, string(res.Status), nil
}

// notifyFundingCredited tells the wallet owner about a confirmed top-up.
func (s *Server) notifyFundingCredited(ctx context.Context, t domain.WalletTransaction) {
	var owner string
	if err := s.pool.QueryRow(ctx, `SELECT user_id FROM wallets WHERE id=$1`, t.WalletID).Scan(&owner); err != nil {
		return
	}
	s.notifyUser(ctx, owner, "WALLET_FUNDED", "Wallet funded",
		fmt.Sprintf("%s was added to your wallet.", formatKobo(t.AmountKobo)),
		map[string]any{"url": "/app/wallet"})
}

// formatKobo renders integer kobo as naira with thousands separators.
func formatKobo(kobo int64) string {
	whole := kobo / 100
	cents := kobo % 100
	digits := fmt.Sprintf("%d", whole)
	grouped := ""
	for i, d := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			grouped += ","
		}
		grouped += string(d)
	}
	return fmt.Sprintf("₦%s.%02d", grouped, cents)
}

// webhookWalletFunding routes provider callbacks that belong to a wallet
// top-up. The callback only identifies the reference; status, amount and
// currency are always re-verified server-side before any credit happens.
// It reports whether the reference was a wallet funding reference.
func (s *Server) webhookWalletFunding(w http.ResponseWriter, r *http.Request, reference string) bool {
	var exists bool
	if err := s.pool.QueryRow(r.Context(),
		`SELECT EXISTS(SELECT 1 FROM wallet_transactions WHERE reference=$1)`, reference).Scan(&exists); err != nil {
		httpx.Error(w, err)
		return true
	}
	if !exists {
		return false
	}
	t, status, err := s.settleWalletFunding(r.Context(), reference, "")
	if err != nil {
		httpx.Error(w, err)
		return true
	}
	s.audit(r.Context(), "", "wallet.funding_webhook", "wallet_transaction", t.ID,
		map[string]any{"reference": reference, "status": status})
	httpx.JSON(w, http.StatusOK, map[string]any{"received": true, "wallet": true, "status": status})
	return true
}

func walletOwner(ctx context.Context, tx pgx.Tx, walletID string) (string, error) {
	var owner string
	if err := tx.QueryRow(ctx, `SELECT user_id FROM wallets WHERE id=$1`, walletID).Scan(&owner); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", wallet.ErrNotFound
		}
		return "", err
	}
	return owner, nil
}

const walletTransactionColumns = `id, wallet_id, reference, type, direction, amount_kobo, currency, status,
	description, provider, COALESCE(provider_reference,''), COALESCE(idempotency_key,''),
	related_ticket_id, related_transaction_id, created_at, updated_at`

func scanWalletTransaction(row pgx.Row, t *domain.WalletTransaction) error {
	return row.Scan(&t.ID, &t.WalletID, &t.Reference, &t.Type, &t.Direction, &t.AmountKobo,
		&t.Currency, &t.Status, &t.Description, &t.Provider, &t.ProviderReference,
		&t.IdempotencyKey, &t.RelatedTicketID, &t.RelatedTransactionID, &t.CreatedAt, &t.UpdatedAt)
}

func scanWalletTransactions(rows pgx.Rows) ([]domain.WalletTransaction, error) {
	defer rows.Close()
	list := []domain.WalletTransaction{}
	for rows.Next() {
		var t domain.WalletTransaction
		if err := scanWalletTransaction(rows, &t); err != nil {
			return nil, err
		}
		list = append(list, t)
	}
	return list, rows.Err()
}

func loadTicketTx(ctx context.Context, tx pgx.Tx, id string) (domain.Ticket, error) {
	var t domain.Ticket
	err := tx.QueryRow(ctx,
		`SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
		        t.currency, t.status, t.qr_token, tp.name, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
		 FROM tickets t JOIN ticket_prices tp ON tp.id = t.ticket_price_id
		 WHERE t.id=$1`, id).Scan(
		&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
		&t.Currency, &t.Status, &t.QRToken, &t.TicketType, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, httpx.NotFound("ticket not found")
	}
	return t, err
}
