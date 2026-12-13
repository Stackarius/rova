package httpx

import (
	"compress/gzip"
	"io"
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

func compressiblePayload() map[string]any {
	participants := make([]map[string]any, 0, 40)
	for i := 0; i < 40; i++ {
		participants = append(participants, map[string]any{
			"checkInId":         "f47ac10b-58cc-4372-a567-0e02b2c3d479",
			"estimatedPosition": i + 1,
			"joinedAt":          "2026-12-12T14:00:00Z",
			"isCurrentUser":     i == 7,
		})
	}
	return map[string]any{
		"queue": map[string]any{
			"sessionId":            "0d4c9f4e-1f3a-4a2e-9f8e-2c6a1b7d5e30",
			"stationId":            "9b2f6c1a-3e4d-4f5a-8b7c-1d2e3f4a5b6c",
			"stationName":          "Main Gate",
			"estimatedQueueSize":   41,
			"queueLengthMinMetres": 24.6,
			"queueLengthMaxMetres": 41.0,
			"spacingMetres":        0.8,
			"spacingCalibrated":    true,
			"boardingsLastHour":    37,
			"activity":             "STABLE",
			"freshness":            "RECENT",
			"ageMinutes":           2,
			"confidence":           "HIGH",
			"confidenceScore":      95,
			"confidenceReasons":    []string{"fresh queue observation", "verified observation", "many live check-ins"},
			"participants":         participants,
		},
	}
}

func TestGzip(t *testing.T) {
	payload := compressiblePayload()
	plain := httptest.NewRecorder()
	JSON(plain, http.StatusOK, payload)

	h := Gzip(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		JSON(w, http.StatusOK, payload)
	}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/stations/x/queue/live", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatal("expected a gzip-encoded response")
	}
	if rec.Header().Get("Content-Length") != "" {
		t.Fatal("content-length must be dropped when compressing")
	}
	ratio := float64(rec.Body.Len()) / float64(plain.Body.Len())
	t.Logf("queue payload: %d -> %d bytes (%.0f%% of original)", plain.Body.Len(), rec.Body.Len(), ratio*100)
	if ratio > 0.35 {
		t.Fatalf("queue payload should compress well, got %.0f%% of original", ratio*100)
	}

	zr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatalf("gzip reader: %v", err)
	}
	decoded, err := io.ReadAll(zr)
	if err != nil {
		t.Fatalf("decompress: %v", err)
	}
	if string(decoded) != plain.Body.String() {
		t.Fatal("decompressed body differs from the original")
	}

	// Clients that do not accept gzip get the plain response.
	reqPlain := httptest.NewRequest(http.MethodGet, "/", nil)
	recPlain := httptest.NewRecorder()
	h.ServeHTTP(recPlain, reqPlain)
	if recPlain.Header().Get("Content-Encoding") != "" {
		t.Fatal("must not compress when the client did not ask for gzip")
	}
}

func TestGzipSkipsNonCompressibleResponses(t *testing.T) {
	h := Gzip(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte{0x00, 0x01, 0x02})
	}))
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Header().Get("Content-Encoding") != "" {
		t.Fatal("binary responses must not be gzipped")
	}
}

func BenchmarkGzipQueuePayload(b *testing.B) {
	payload := compressiblePayload()
	h := Gzip(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		JSON(w, http.StatusOK, payload)
	}))
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
	}
}

func TestRateLimiterRetryAfter(t *testing.T) {
	rl := NewRateLimiter(1, time.Minute)
	h := rl.GlobalMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/wallet", nil)
	req.RemoteAddr = "203.0.113.9:1234"
	h.ServeHTTP(httptest.NewRecorder(), req)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429", rec.Code)
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Fatal("429 must include Retry-After")
	}
}
