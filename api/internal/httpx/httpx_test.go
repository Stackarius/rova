package httpx

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestRateLimiterAllow(t *testing.T) {
	rl := NewRateLimiter(2, time.Minute)
	if !rl.Allow("ip:/path") || !rl.Allow("ip:/path") {
		t.Fatal("first two requests should be allowed")
	}
	if rl.Allow("ip:/path") {
		t.Fatal("third request should be limited")
	}
	if !rl.Allow("other:/path") {
		t.Fatal("a different key should have its own bucket")
	}
}

func TestRateLimiterEvictsExpiredBuckets(t *testing.T) {
	rl := NewRateLimiter(5, 10*time.Millisecond)
	for i := 0; i < 50; i++ {
		rl.Allow(string(rune('a'+i%26)) + string(rune('a'+i/26)))
	}
	time.Sleep(20 * time.Millisecond)
	rl.Allow("trigger-sweep")
	rl.mu.Lock()
	size := len(rl.buckets)
	rl.mu.Unlock()
	if size > 1 {
		t.Fatalf("expired buckets should be evicted, still have %d", size)
	}
}

func TestRateLimiterMiddleware(t *testing.T) {
	rl := NewRateLimiter(1, time.Minute)
	h := rl.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/login", nil)
	req.RemoteAddr = "203.0.113.7:5555"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("first request: got %d, want 200", rec.Code)
	}

	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req)
	if rec2.Code != http.StatusTooManyRequests {
		t.Fatalf("second request: got %d, want 429", rec2.Code)
	}
}

func TestCORS(t *testing.T) {
	h := CORS([]string{"http://localhost:3000"})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	t.Run("allowed preflight", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/login", nil)
		req.Header.Set("Origin", "http://localhost:3000/")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("got %d, want 204", rec.Code)
		}
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:3000" {
			t.Fatalf("allow-origin: %q", got)
		}
	})

	t.Run("disallowed origin", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/login", nil)
		req.Header.Set("Origin", "http://evil.example")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal("disallowed origin received an allow-origin header")
		}
	})
}

func TestDecode(t *testing.T) {
	type body struct {
		Name string `json:"name"`
	}

	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"name":"Ada"}`))
	var b body
	if err := Decode(req, &b); err != nil {
		t.Fatalf("Decode: %v", err)
	}
	if b.Name != "Ada" {
		t.Fatalf("name: %q", b.Name)
	}

	reqBad := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"unknown":1}`))
	if err := Decode(reqBad, &b); err == nil {
		t.Fatal("unknown field should be rejected")
	}
}

func TestErrorWritesStructuredJSON(t *testing.T) {
	rec := httptest.NewRecorder()
	Error(rec, BadRequest("nope"))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status: got %d, want 400", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Fatalf("content-type: %q", ct)
	}
	if !strings.Contains(rec.Body.String(), `"code":"BAD_REQUEST"`) {
		t.Fatalf("body: %s", rec.Body.String())
	}
}
