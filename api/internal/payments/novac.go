package payments

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// NovacProvider talks to Novac Payment's checkout API.
//
// Contract implemented from the official documentation:
// https://developer.novacpayment.com/docs/introduction/welcome-to-novac
//   - POST /api/v1/initiate                      (create checkout, Bearer key)
//   - GET  /api/v1/checkout/{reference}/verify   (authoritative status)
//   - Webhooks: JSON body, source verified by IP allowlist (Novac IPs), then
//     always re-verified via the verify endpoint.
//
// Amounts: Novac's API uses major currency units (e.g. 150.00 NGN); ROVA
// stores kobo, so the adapter converts at the boundary.
type NovacProvider struct {
	BaseURL    string
	APIKey     string
	WebhookIPs []string
	Client     *http.Client
}

// DefaultNovacWebhookIP is Novac's documented webhook source address. Novac may
// add more addresses over time; override with NOVAC_WEBHOOK_IPS.
const DefaultNovacWebhookIP = "18.233.137.110"

// NewNovacProvider builds the Novac adapter if configured.
func NewNovacProvider(baseURL, apiKey string, webhookIPs []string) (*NovacProvider, error) {
	if baseURL == "" || apiKey == "" {
		return nil, fmt.Errorf("%w: NOVAC_BASE_URL and NOVAC_API_KEY must be set, or use PAYMENT_PROVIDER=mock", ErrNotConfigured)
	}
	if len(webhookIPs) == 0 {
		webhookIPs = []string{DefaultNovacWebhookIP}
	}
	return &NovacProvider{
		BaseURL:    strings.TrimRight(baseURL, "/"),
		APIKey:     apiKey,
		WebhookIPs: webhookIPs,
	}, nil
}

func (n *NovacProvider) Name() string { return "novac" }
func (n *NovacProvider) IsMock() bool { return false }

func (n *NovacProvider) httpClient() *http.Client {
	if n.Client != nil {
		return n.Client
	}
	// A real network hop needs a deadline of its own in case the caller's
	// context has none.
	return &http.Client{Timeout: 20 * time.Second}
}

// do performs an authenticated JSON request and decodes the response into out.
// The HTTP status is returned so callers can treat documented statuses (e.g.
// 404 "no record found" on verify) specially.
func (n *NovacProvider) do(ctx context.Context, method, path string, payload, out any) (int, error) {
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return 0, err
		}
		body = bytes.NewReader(b)
	}

	req, err := http.NewRequestWithContext(ctx, method, n.BaseURL+path, body)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+n.APIKey)
	req.Header.Set("Accept", "application/json")
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	res, err := n.httpClient().Do(req)
	if err != nil {
		return 0, fmt.Errorf("novac request failed: %w", err)
	}
	defer res.Body.Close()

	// Responses are small; cap the read so a misbehaving gateway can't flood us.
	data, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return res.StatusCode, err
	}
	if len(data) == 0 {
		return res.StatusCode, fmt.Errorf("novac returned an empty response (HTTP %d)", res.StatusCode)
	}
	if err := json.Unmarshal(data, out); err != nil {
		return res.StatusCode, fmt.Errorf("novac response could not be parsed (HTTP %d): %w; body: %q", res.StatusCode, err, responseSnippet(data))
	}
	return res.StatusCode, nil
}

// responseSnippet returns a short, whitespace-collapsed preview of a body that
// failed to parse, so configuration mistakes (wrong base URL, HTML error page,
// plain-text gateway message) are visible without logging the whole response.
func responseSnippet(data []byte) string {
	s := strings.Join(strings.Fields(string(data)), " ")
	runes := []rune(s)
	if len(runes) > 120 {
		return string(runes[:120]) + "..."
	}
	return s
}

type novacInitRequest struct {
	TransactionReference string  `json:"transactionReference"`
	Amount               float64 `json:"amount,omitempty"`
	Currency             string  `json:"currency,omitempty"`
	RedirectURL          string  `json:"redirectUrl,omitempty"`
	// The API expects a string here, not a JSON object.
	MetaData              string                  `json:"metaData,omitempty"`
	CheckoutCustomerData  *novacCustomerData      `json:"checkoutCustomerData,omitempty"`
	CheckoutCustomization *novacCustomizationData `json:"checkoutCustomizationData,omitempty"`
}

type novacCustomerData struct {
	Email     string `json:"email"`
	FirstName string `json:"firstName"`
	LastName  string `json:"lastName"`
}

type novacCustomizationData struct {
	PaymentDescription string `json:"paymentDescription,omitempty"`
}

type novacInitData struct {
	TransactionReference string `json:"transactionReference"`
	PaymentRedirectURL   string `json:"paymentRedirectUrl"`
	PublicKey            string `json:"publicKey"`
	StatusCode           string `json:"statusCode"`
	StatusMessage        string `json:"statusMessage"`
}

type novacInitResponse struct {
	Status  bool           `json:"status"`
	Message string         `json:"message"`
	Data    *novacInitData `json:"data"`
}

func (n *NovacProvider) Initialize(ctx context.Context, req InitRequest) (InitResult, error) {
	firstName, lastName := splitName(req.CustomerName)

	payload := novacInitRequest{
		TransactionReference: req.Reference,
		Amount:               float64(req.AmountKobo) / 100,
		Currency:             req.Currency,
		RedirectURL:          req.RedirectURL,
		CheckoutCustomerData: &novacCustomerData{
			Email:     req.Email,
			FirstName: firstName,
			LastName:  lastName,
		},
		CheckoutCustomization: &novacCustomizationData{PaymentDescription: req.Description},
	}

	var out novacInitResponse
	status, err := n.do(ctx, http.MethodPost, "/api/v1/initiate", payload, &out)
	if err != nil {
		return InitResult{}, err
	}
	if status >= 400 || !out.Status || out.Data == nil {
		msg := out.Message
		if msg == "" {
			msg = fmt.Sprintf("HTTP %d", status)
		}
		return InitResult{}, fmt.Errorf("novac could not initialize the payment: %s", msg)
	}
	if out.Data.PaymentRedirectURL == "" {
		return InitResult{}, errors.New("novac returned no checkout URL")
	}

	return InitResult{
		ProviderReference: out.Data.TransactionReference,
		CheckoutURL:       out.Data.PaymentRedirectURL,
	}, nil
}

type novacVerifyData struct {
	Status                 string  `json:"status"`
	ID                     int64   `json:"id"`
	TransactionReference   string  `json:"transactionReference"`
	Amount                 float64 `json:"amount"`
	ChargedAmount          float64 `json:"chargedAmount"`
	Currency               string  `json:"currency"`
	GatewayResponseCode    string  `json:"gatewayResponseCode"`
	GatewayResponseMessage string  `json:"gatewayResponseMessage"`
}

type novacVerifyResponse struct {
	Status  bool             `json:"status"`
	Message string           `json:"message"`
	Data    *novacVerifyData `json:"data"`
}

// novacStatus maps Novac's transaction states onto our provider statuses.
func novacStatus(s string) Status {
	switch strings.ToLower(s) {
	case "successful":
		return StatusSuccessful
	case "failed", "reversed":
		// A reversal needs manual follow-up if a ticket was already issued;
		// we never auto-invalidate a redeemed ticket from a webhook.
		return StatusFailed
	case "abandoned":
		return StatusAbandoned
	default: // pending, verification_pending, unknown
		return StatusPending
	}
}

func (n *NovacProvider) Verify(ctx context.Context, reference string) (VerifyResult, error) {
	var out novacVerifyResponse
	status, err := n.do(ctx, http.MethodGet, "/api/v1/checkout/"+url.PathEscape(reference)+"/verify", nil, &out)
	if err != nil {
		return VerifyResult{}, err
	}
	// 404 means Novac has no record yet (checkout not opened/completed).
	if status == http.StatusNotFound || (!out.Status && out.Data == nil) {
		return VerifyResult{Reference: reference, Status: StatusPending}, nil
	}
	if status >= 400 {
		msg := out.Message
		if msg == "" {
			msg = fmt.Sprintf("HTTP %d", status)
		}
		return VerifyResult{}, fmt.Errorf("novac could not verify the payment: %s", msg)
	}
	if out.Data == nil {
		return VerifyResult{Reference: reference, Status: StatusPending}, nil
	}

	return VerifyResult{
		Reference:         reference,
		ProviderReference: out.Data.TransactionReference,
		Status:            novacStatus(out.Data.Status),
		AmountKobo:        int64(math.Round(out.Data.Amount * 100)),
		Currency:          out.Data.Currency,
	}, nil
}

type novacWebhookPayload struct {
	Notify     string `json:"notify"`
	NotifyType string `json:"notifyType"`
	Data       struct {
		Status               string  `json:"status"`
		Reference            string  `json:"reference"`
		TransactionReference string  `json:"transactionReference"`
		Amount               float64 `json:"amount"`
		Currency             string  `json:"currency"`
	} `json:"data"`
}

// ParseWebhook checks the sender against Novac's published IP addresses and
// extracts the transaction reference. Novac does not sign webhooks, so the
// caller must still verify the transaction status server-side afterwards.
func (n *NovacProvider) ParseWebhook(clientIP string, headers map[string]string, body []byte) (string, error) {
	if !n.webhookIPAllowed(clientIP) {
		return "", fmt.Errorf("webhook rejected: source IP %q is not an allowed Novac address", clientIP)
	}
	var payload novacWebhookPayload
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", errors.New("webhook rejected: invalid JSON payload")
	}
	if payload.Notify == "payout" {
		return "", errors.New("webhook rejected: payout notifications are not payment webhooks")
	}
	if ref := strings.TrimSpace(payload.Data.TransactionReference); ref != "" {
		return ref, nil
	}
	// Recurring/subscription events carry the reference in `reference`.
	if ref := strings.TrimSpace(payload.Data.Reference); ref != "" {
		return ref, nil
	}
	return "", errors.New("webhook rejected: payload has no transaction reference")
}

func (n *NovacProvider) webhookIPAllowed(ip string) bool {
	ip = normalizeIP(ip)
	if ip == "" {
		return false
	}
	for _, allowed := range n.WebhookIPs {
		if normalizeIP(allowed) == ip {
			return true
		}
	}
	return false
}

// normalizeIP strips IPv4-mapped IPv6 prefixes ("::ffff:") so a v6 socket
// presenting a v4 address still matches the allowlist.
func normalizeIP(ip string) string {
	ip = strings.TrimSpace(ip)
	return strings.TrimPrefix(ip, "::ffff:")
}

func splitName(full string) (first, last string) {
	parts := strings.Fields(full)
	switch len(parts) {
	case 0:
		return "Student", "Passenger"
	case 1:
		return parts[0], parts[0]
	default:
		return parts[0], strings.Join(parts[1:], " ")
	}
}
