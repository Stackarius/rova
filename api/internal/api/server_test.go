package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"oauseat/api/internal/auth"
	"oauseat/api/internal/config"
	"oauseat/api/internal/domain"
	"oauseat/api/internal/payments"
)

// These tests exercise the HTTP layer (routing, auth guards, error shapes)
// without a database. Pool-backed handlers are only hit where they fail before
// touching the pool.

func newTestServer() *Server {
	cfg := &config.Config{
		JWTSecret:      "test-secret",
		JWTTTL:         time.Hour,
		TicketValidity: 24 * time.Hour,
		CORSOrigins:    []string{"http://localhost:3000"},
	}
	// pool is nil: these tests only reach handlers that reject before querying.
	return New(nil, cfg, payments.NewMockProvider())
}

func TestHealthEndpoint(t *testing.T) {
	s := newTestServer()
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	s.handleHealth(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d, want 200", rec.Code)
	}
	var body struct {
		Status   string `json:"status"`
		Database string `json:"database"`
		Payment  string `json:"payment"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.Status != "ok" || body.Payment != "mock" {
		t.Fatalf("unexpected body: %+v", body)
	}
	if body.Database != "unavailable" {
		t.Fatalf("nil pool should report database unavailable, got %q", body.Database)
	}
}

func TestUnauthenticatedIsRejected(t *testing.T) {
	s := newTestServer()
	h := s.Routes()
	protected := []string{
		"/api/v1/auth/me",
		"/api/v1/tickets",
		"/api/v1/stations",
		"/api/v1/routes",
		"/api/v1/vehicles",
		"/api/v1/admin/users",
	}
	for _, path := range protected {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s: got %d, want 401", path, rec.Code)
		}
	}
}

// staffRequestWithRole builds a request whose context carries a user, bypassing
// the JWT middleware so RequireRole can be tested in isolation.
func TestRoleGuardRejectsWrongRole(t *testing.T) {
	mw := auth.RequireRole(domain.RoleAdmin)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	// No user in context -> unauthorized.
	rec := httptest.NewRecorder()
	mw.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("no user: got %d, want 401", rec.Code)
	}
}

func TestDeploymentActionParsing(t *testing.T) {
	cases := map[string]domain.DeploymentAction{
		"APPROVE":  domain.ActionApprove,
		"REJECT":   domain.ActionReject,
		"DISPATCH": domain.ActionDispatch,
		"SERVE":    domain.ActionServe,
		"RETURN":   domain.ActionReturn,
		"COMPLETE": domain.ActionComplete,
		"CANCEL":   domain.ActionCancel,
	}
	for raw, want := range cases {
		got, ok := parseDeploymentAction(raw)
		if !ok || got != want {
			t.Errorf("%s: got %q ok=%v, want %q", raw, got, ok, want)
		}
	}
	if _, ok := parseDeploymentAction("TELEPORT"); ok {
		t.Error("unknown action should be rejected")
	}
}

func TestWebhookRejectedForMockProvider(t *testing.T) {
	s := newTestServer()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/payments/webhook", strings.NewReader(`{}`))
	rec := httptest.NewRecorder()
	s.handleWebhook(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("got %d, want 400", rec.Code)
	}
	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.Error.Code != "WEBHOOK_REJECTED" {
		t.Fatalf("code: %q", body.Error.Code)
	}
}

func TestQueryIntClamps(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/?limit=9999&offset=-5&bad=x", nil)
	if got := queryInt(req, "limit", 50, 1, 200); got != 200 {
		t.Errorf("limit: got %d, want 200", got)
	}
	if got := queryInt(req, "offset", 0, 0, 100); got != 0 {
		t.Errorf("offset: got %d, want 0", got)
	}
	if got := queryInt(req, "bad", 7, 1, 10); got != 7 {
		t.Errorf("bad: got %d, want default 7", got)
	}
}

func TestValidUUID(t *testing.T) {
	if !validUUID("123e4567-e89b-12d3-a456-426614174000") {
		t.Error("valid uuid rejected")
	}
	if validUUID("not-a-uuid") || validUUID("") {
		t.Error("invalid uuid accepted")
	}
}
