package payments

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// Status values returned by a provider.
type Status string

const (
	StatusPending    Status = "PENDING"
	StatusSuccessful Status = "SUCCESSFUL"
	StatusFailed     Status = "FAILED"
	StatusAbandoned  Status = "ABANDONED"
)

// InitRequest is the input to provider initialization.
type InitRequest struct {
	Reference    string
	AmountKobo   int64
	Currency     string
	Email        string
	CustomerName string
	Description  string
	// RedirectURL is where the provider sends the customer after checkout.
	RedirectURL string
}

// InitResult is the checkout information returned to the frontend.
type InitResult struct {
	ProviderReference string            `json:"providerReference,omitempty"`
	CheckoutURL       string            `json:"checkoutUrl,omitempty"`
	IsMock            bool              `json:"isMock"`
	Fields            map[string]string `json:"fields,omitempty"`
}

// VerifyResult is the provider's authoritative payment status.
type VerifyResult struct {
	Reference         string
	ProviderReference string
	Status            Status
	AmountKobo        int64
	Currency          string
}

// Provider abstracts a payment gateway. Implementations must be authoritative:
// the backend never trusts a frontend "paid" signal. A context is passed so a
// real HTTP adapter can honour request timeouts and cancellation.
type Provider interface {
	Name() string
	IsMock() bool
	Initialize(ctx context.Context, req InitRequest) (InitResult, error)
	Verify(ctx context.Context, reference string) (VerifyResult, error)
	// ParseWebhook validates an incoming webhook and returns the affected
	// reference. clientIP is the caller's address (webhooks are authenticated
	// by source address where the provider supports no signatures).
	ParseWebhook(clientIP string, headers map[string]string, body []byte) (reference string, err error)
}

// ErrNotConfigured indicates a real provider is selected but not configured.
var ErrNotConfigured = errors.New("payment provider is not configured")

// MockProvider simulates payments for local development only.
// Successful mock payments are always labelled as mock in the UI.
type MockProvider struct{}

// NewMockProvider builds the mock provider.
func NewMockProvider() *MockProvider { return &MockProvider{} }

func (m *MockProvider) Name() string { return "mock" }
func (m *MockProvider) IsMock() bool { return true }

func (m *MockProvider) Initialize(ctx context.Context, req InitRequest) (InitResult, error) {
	return InitResult{
		ProviderReference: "MOCK-" + req.Reference,
		IsMock:            true,
		Fields: map[string]string{
			"note": "Demo payment. No real money is moved.",
		},
	}, nil
}

// Verify is authoritative only for mock payments that the backend has already
// marked successful via the mock-confirm endpoint. It never confirms on its own.
func (m *MockProvider) Verify(ctx context.Context, reference string) (VerifyResult, error) {
	return VerifyResult{Reference: reference, Status: StatusPending}, nil
}

func (m *MockProvider) ParseWebhook(clientIP string, headers map[string]string, body []byte) (string, error) {
	return "", errors.New("mock provider does not accept external webhooks")
}

// New selects a provider from configuration. webhookIPs is only used by
// providers that authenticate callbacks by source address (Novac).
func New(kind, baseURL, apiKey string, webhookIPs []string) (Provider, error) {
	switch kind {
	case "", "mock":
		return NewMockProvider(), nil
	case "novac":
		return NewNovacProvider(baseURL, apiKey, webhookIPs)
	default:
		return nil, fmt.Errorf("unknown PAYMENT_PROVIDER %q", kind)
	}
}

// Now is overridable in tests.
var Now = time.Now
