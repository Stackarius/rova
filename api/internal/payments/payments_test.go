package payments

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestNewSelectsProvider(t *testing.T) {
	p, err := New("", "", "", nil)
	if err != nil || p.Name() != "mock" || !p.IsMock() {
		t.Fatalf("default provider: %v %v", p, err)
	}

	if _, err := New("unknown", "", "", nil); err == nil {
		t.Fatal("unknown provider should error")
	}

	if _, err := New("novac", "", "", nil); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("unconfigured novac: got %v, want ErrNotConfigured", err)
	}

	n, err := New("novac", "https://api.novacpayment.com", "key", nil)
	if err != nil || n.Name() != "novac" || n.IsMock() {
		t.Fatalf("configured novac: %v %v", n, err)
	}
}

func TestMockInitialize(t *testing.T) {
	m := NewMockProvider()
	res, err := m.Initialize(context.Background(), InitRequest{Reference: "ROVA-1", AmountKobo: 50000, Currency: "NGN"})
	if err != nil {
		t.Fatalf("Initialize: %v", err)
	}
	if !res.IsMock {
		t.Fatal("mock init must be marked mock")
	}
	if res.ProviderReference != "MOCK-ROVA-1" {
		t.Fatalf("provider reference: %q", res.ProviderReference)
	}
	if strings.Contains(strings.ToLower(res.Fields["note"]), "real money") == false {
		t.Fatalf("mock note should state no real money moves, got %q", res.Fields["note"])
	}
}

func TestMockVerifyNeverConfirms(t *testing.T) {
	res, err := NewMockProvider().Verify(context.Background(), "ROVA-1")
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if res.Status != StatusPending {
		t.Fatalf("mock verify must not self-confirm, got %s", res.Status)
	}
}

func TestMockRejectsWebhooks(t *testing.T) {
	if _, err := NewMockProvider().ParseWebhook("1.2.3.4", nil, []byte(`{}`)); err == nil {
		t.Fatal("mock provider must reject external webhooks")
	}
}

func TestNovacInitialize(t *testing.T) {
	var gotAuth, gotPath string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":true,"message":"Transaction Initialized successfully","data":{"transactionReference":"ROVA-123","amount":150,"statusCode":"01","statusMessage":"ok","publicKey":"pk_test","paymentRedirectUrl":"https://checkout.novacpayment.com/pay/abc"}}`))
	}))
	defer srv.Close()

	n, err := NewNovacProvider(srv.URL, "test-key", nil)
	if err != nil {
		t.Fatalf("construct: %v", err)
	}
	res, err := n.Initialize(context.Background(), InitRequest{
		Reference:    "ROVA-123",
		AmountKobo:   15000,
		Currency:     "NGN",
		Email:        "ada@example.com",
		CustomerName: "Ada Obi",
		Description:  "Campus Shuttle",
		RedirectURL:  "http://localhost:3000/app/checkout/ROVA-123",
	})
	if err != nil {
		t.Fatalf("Initialize: %v", err)
	}
	if gotAuth != "Bearer test-key" {
		t.Errorf("authorization header: %q", gotAuth)
	}
	if gotPath != "/api/v1/initiate" {
		t.Errorf("path: %q", gotPath)
	}
	if gotBody["amount"] != float64(150) {
		t.Errorf("amount must be sent in major units, got %v", gotBody["amount"])
	}
	cust, _ := gotBody["checkoutCustomerData"].(map[string]any)
	if cust["firstName"] != "Ada" || cust["lastName"] != "Obi" || cust["email"] != "ada@example.com" {
		t.Errorf("customer data: %v", cust)
	}
	if gotBody["redirectUrl"] != "http://localhost:3000/app/checkout/ROVA-123" {
		t.Errorf("redirectUrl: %v", gotBody["redirectUrl"])
	}
	if res.CheckoutURL != "https://checkout.novacpayment.com/pay/abc" {
		t.Errorf("checkout url: %q", res.CheckoutURL)
	}
	if res.ProviderReference != "ROVA-123" {
		t.Errorf("provider reference: %q", res.ProviderReference)
	}
}

// A non-JSON 200 response (wrong base URL, plain-text gateway message) must
// surface a body snippet so the misconfiguration is diagnosable.
func TestNovacInitializeUnparseableResponse(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		_, _ = w.Write([]byte("Transaction reference already exists"))
	}))
	defer srv.Close()

	n, _ := NewNovacProvider(srv.URL, "k", nil)
	_, err := n.Initialize(context.Background(), InitRequest{
		Reference: "ROVA-1", AmountKobo: 100, Currency: "NGN", Email: "ada@example.com",
	})
	if err == nil || !strings.Contains(err.Error(), "Transaction reference already exists") {
		t.Fatalf("expected the response body in the error, got %v", err)
	}
}

func TestNovacInitializeFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"status":false,"message":"Empty request not allowed.","data":null}`))
	}))
	defer srv.Close()

	n, _ := NewNovacProvider(srv.URL, "k", nil)
	_, err := n.Initialize(context.Background(), InitRequest{Reference: "ROVA-1"})
	if err == nil || !strings.Contains(err.Error(), "Empty request not allowed") {
		t.Fatalf("got %v, want provider message", err)
	}
}

func TestNovacVerifyMapsStatuses(t *testing.T) {
	cases := []struct {
		novac  string
		want   Status
		amount float64
	}{
		{"successful", StatusSuccessful, 150.5},
		{"failed", StatusFailed, 150},
		{"abandoned", StatusAbandoned, 150},
		{"reversed", StatusFailed, 150},
		{"pending", StatusPending, 150},
		{"verification_pending", StatusPending, 150},
	}
	for _, tc := range cases {
		t.Run(tc.novac, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if !strings.HasPrefix(r.URL.Path, "/api/v1/checkout/ROVA-9/verify") {
					t.Errorf("unexpected path: %s", r.URL.Path)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"status":true,"message":"ok","data":{"status":"` + tc.novac + `","transactionReference":"ROVA-9","amount":` + jsonNumber(tc.amount) + `,"currency":"NGN"}}`))
			}))
			defer srv.Close()

			n, _ := NewNovacProvider(srv.URL, "k", nil)
			res, err := n.Verify(context.Background(), "ROVA-9")
			if err != nil {
				t.Fatalf("Verify: %v", err)
			}
			if res.Status != tc.want {
				t.Errorf("status: got %s, want %s", res.Status, tc.want)
			}
			if res.AmountKobo != int64(tc.amount*100) {
				t.Errorf("amount kobo: got %d, want %d", res.AmountKobo, int64(tc.amount*100))
			}
			if res.Currency != "NGN" {
				t.Errorf("currency: %q", res.Currency)
			}
		})
	}
}

func TestNovacVerifyNotFoundIsPending(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"status":false,"message":"no record found for transaction with reference ROVA-X"}`))
	}))
	defer srv.Close()

	n, _ := NewNovacProvider(srv.URL, "k", nil)
	res, err := n.Verify(context.Background(), "ROVA-X")
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if res.Status != StatusPending {
		t.Fatalf("unknown transaction should be pending, got %s", res.Status)
	}
}

func TestNovacParseWebhook(t *testing.T) {
	n, _ := NewNovacProvider("https://api.novacpayment.com", "k", []string{"18.233.137.110"})

	payload := []byte(`{"notify":"transaction","notifyType":"successful","data":{"status":"successful","transactionReference":"ROVA-42","amount":150,"currency":"NGN"}}`)
	ref, err := n.ParseWebhook("18.233.137.110", nil, payload)
	if err != nil || ref != "ROVA-42" {
		t.Fatalf("valid webhook: ref=%q err=%v", ref, err)
	}

	// IPv4-mapped IPv6 from a dual-stack socket must still be accepted.
	if ref, err := n.ParseWebhook("::ffff:18.233.137.110", nil, payload); err != nil || ref != "ROVA-42" {
		t.Fatalf("mapped IPv6 webhook: ref=%q err=%v", ref, err)
	}

	if _, err := n.ParseWebhook("203.0.113.9", nil, payload); err == nil {
		t.Fatal("webhook from a non-Novac IP must be rejected")
	}
	if _, err := n.ParseWebhook("18.233.137.110", nil, []byte(`not json`)); err == nil {
		t.Fatal("invalid JSON must be rejected")
	}
	if _, err := n.ParseWebhook("18.233.137.110", nil, []byte(`{"notify":"payout","data":{"reference":"x"}}`)); err == nil {
		t.Fatal("payout notification must be rejected on the payment webhook")
	}
	// Recurring events carry the reference in `reference`.
	ref, err = n.ParseWebhook("18.233.137.110", nil, []byte(`{"notify":"recurringtransaction","data":{"reference":"ROVA-77"}}`))
	if err != nil || ref != "ROVA-77" {
		t.Fatalf("recurring webhook: ref=%q err=%v", ref, err)
	}
}

func TestSplitName(t *testing.T) {
	cases := []struct{ in, first, last string }{
		{"Ada Obi", "Ada", "Obi"},
		{"Tunde", "Tunde", "Tunde"},
		{"", "Student", "Passenger"},
		{"Ngozi Chinyere Eze", "Ngozi", "Chinyere Eze"},
	}
	for _, tc := range cases {
		f, l := splitName(tc.in)
		if f != tc.first || l != tc.last {
			t.Errorf("splitName(%q) = %q/%q, want %q/%q", tc.in, f, l, tc.first, tc.last)
		}
	}
}

func jsonNumber(f float64) string {
	b, _ := json.Marshal(f)
	return string(b)
}
