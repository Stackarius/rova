package payments

import (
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
	Reference   string
	AmountKobo  int64
	Currency    string
	Email       string
	Description string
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
// the backend never trusts a frontend "paid" signal.
type Provider interface {
	Name() string
	IsMock() bool
	Initialize(req InitRequest) (InitResult, error)
	Verify(reference string) (VerifyResult, error)
	// ParseWebhook validates an incoming webhook and returns the affected reference.
	ParseWebhook(headers map[string]string, body []byte) (reference string, err error)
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

func (m *MockProvider) Initialize(req InitRequest) (InitResult, error) {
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
func (m *MockProvider) Verify(reference string) (VerifyResult, error) {
	return VerifyResult{Reference: reference, Status: StatusPending}, nil
}

func (m *MockProvider) ParseWebhook(headers map[string]string, body []byte) (string, error) {
	return "", errors.New("mock provider does not accept external webhooks")
}

// NovacProvider is a placeholder adapter. The official Novac API contract has
// not been supplied to this project, so no endpoints, headers, or signatures
// are invented here. Selecting this provider without configuration fails loudly.
type NovacProvider struct {
	BaseURL       string
	APIKey        string
	WebhookSecret string
}

// NewNovacProvider builds the Novac adapter if configured.
func NewNovacProvider(baseURL, apiKey, webhookSecret string) (*NovacProvider, error) {
	if baseURL == "" || apiKey == "" {
		return nil, fmt.Errorf("%w: NOVAC_BASE_URL and NOVAC_API_KEY must be set, or use PAYMENT_PROVIDER=mock", ErrNotConfigured)
	}
	return &NovacProvider{BaseURL: baseURL, APIKey: apiKey, WebhookSecret: webhookSecret}, nil
}

func (n *NovacProvider) Name() string { return "novac" }
func (n *NovacProvider) IsMock() bool { return false }

func (n *NovacProvider) Initialize(req InitRequest) (InitResult, error) {
	return InitResult{}, fmt.Errorf("%w: the Novac initialization contract must be implemented from official documentation before use", ErrNotConfigured)
}

func (n *NovacProvider) Verify(reference string) (VerifyResult, error) {
	return VerifyResult{}, fmt.Errorf("%w: the Novac verification contract must be implemented from official documentation", ErrNotConfigured)
}

func (n *NovacProvider) ParseWebhook(headers map[string]string, body []byte) (string, error) {
	return "", fmt.Errorf("%w: the Novac webhook signature contract must be implemented from official documentation", ErrNotConfigured)
}

// New selects a provider from configuration.
func New(kind, baseURL, apiKey, webhookSecret string) (Provider, error) {
	switch kind {
	case "", "mock":
		return NewMockProvider(), nil
	case "novac":
		return NewNovacProvider(baseURL, apiKey, webhookSecret)
	default:
		return nil, fmt.Errorf("unknown PAYMENT_PROVIDER %q", kind)
	}
}

// Now is overridable in tests.
var Now = time.Now
