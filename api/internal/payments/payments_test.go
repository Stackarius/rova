package payments

import (
	"errors"
	"strings"
	"testing"
)

func TestNewSelectsProvider(t *testing.T) {
	p, err := New("", "", "", "")
	if err != nil || p.Name() != "mock" || !p.IsMock() {
		t.Fatalf("default provider: %v %v", p, err)
	}

	if _, err := New("unknown", "", "", ""); err == nil {
		t.Fatal("unknown provider should error")
	}

	if _, err := New("novac", "", "", ""); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("unconfigured novac: got %v, want ErrNotConfigured", err)
	}
}

func TestMockInitialize(t *testing.T) {
	m := NewMockProvider()
	res, err := m.Initialize(InitRequest{Reference: "OAU-1", AmountKobo: 50000, Currency: "NGN"})
	if err != nil {
		t.Fatalf("Initialize: %v", err)
	}
	if !res.IsMock {
		t.Fatal("mock init must be marked mock")
	}
	if res.ProviderReference != "MOCK-OAU-1" {
		t.Fatalf("provider reference: %q", res.ProviderReference)
	}
	if strings.Contains(strings.ToLower(res.Fields["note"]), "real money") == false {
		t.Fatalf("mock note should state no real money moves, got %q", res.Fields["note"])
	}
}

func TestMockVerifyNeverConfirms(t *testing.T) {
	res, err := NewMockProvider().Verify("OAU-1")
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if res.Status != StatusPending {
		t.Fatalf("mock verify must not self-confirm, got %s", res.Status)
	}
}

func TestMockRejectsWebhooks(t *testing.T) {
	if _, err := NewMockProvider().ParseWebhook(nil, []byte(`{}`)); err == nil {
		t.Fatal("mock provider must reject external webhooks")
	}
}

func TestNovacFailsClosed(t *testing.T) {
	n, err := NewNovacProvider("https://example.test", "key", "secret")
	if err != nil {
		t.Fatalf("construct: %v", err)
	}
	if _, err := n.Initialize(InitRequest{}); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("Initialize: got %v", err)
	}
	if _, err := n.Verify("ref"); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("Verify: got %v", err)
	}
	if _, err := n.ParseWebhook(nil, nil); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("ParseWebhook: got %v", err)
	}
}
