package api

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"rova/api/internal/httpx"
)

// newStreamTestServer builds the real SSE handler behind the same middleware
// chain Server.Routes uses: Recover -> Logger -> CORS -> Gzip -> rate limit.
// Auth is omitted because it needs a database; it is orthogonal to streaming
// and the handler tolerates an empty user in context.
func newStreamTestServer(t *testing.T, writeTimeout time.Duration) (*httptest.Server, *Server) {
	t.Helper()
	s := &Server{queueHub: newQueueHub()}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/stations/{id}/queue/stream", s.handleQueueStream)
	limiter := httpx.NewRateLimiter(10000, time.Minute)
	handler := httpx.Chain(
		mux,
		httpx.Recover,
		httpx.Logger,
		httpx.CORS([]string{"http://localhost:3000"}),
		httpx.Gzip,
		limiter.GlobalMiddleware,
	)
	ts := httptest.NewUnstartedServer(handler)
	ts.Config.WriteTimeout = writeTimeout
	ts.Start()
	t.Cleanup(ts.Close)
	return ts, s
}

// openStream starts an SSE request advertising gzip, like a browser does.
func openStream(t *testing.T, ts *httptest.Server, stationID string, timeout time.Duration) (*http.Response, *bufio.Reader, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/v1/stations/"+stationID+"/queue/stream", nil)
	if err != nil {
		cancel()
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("Accept-Encoding", "gzip")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		cancel()
		t.Fatalf("open stream: %v", err)
	}
	t.Cleanup(func() {
		res.Body.Close()
		cancel()
	})
	return res, bufio.NewReader(res.Body), cancel
}

func readSSEEvent(t *testing.T, r *bufio.Reader) (event, data string) {
	t.Helper()
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			t.Fatalf("read SSE event: %v", err)
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			return event, data
		}
		if v, ok := strings.CutPrefix(line, "event: "); ok {
			event = v
		}
		if v, ok := strings.CutPrefix(line, "data: "); ok {
			data = v
		}
	}
}

// waitForEvent skips keep-alive comments and returns the data of the wanted event.
func waitForEvent(t *testing.T, r *bufio.Reader, want string) string {
	t.Helper()
	for {
		event, data := readSSEEvent(t, r)
		if event == want {
			return data
		}
	}
}

func TestQueueStreamThroughMiddlewareChain(t *testing.T) {
	const station = "11111111-1111-1111-1111-111111111111"
	ts, s := newStreamTestServer(t, 0)
	res, reader, _ := openStream(t, ts, station, 10*time.Second)

	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
	if ct := res.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
		t.Fatalf("content-type = %q, want text/event-stream", ct)
	}
	if enc := res.Header.Get("Content-Encoding"); enc != "" {
		t.Fatalf("SSE must bypass gzip, got Content-Encoding %q", enc)
	}

	if data := waitForEvent(t, reader, "ready"); !strings.Contains(data, station) {
		t.Fatalf("ready event data = %q, want station id", data)
	}

	// The event must arrive while the connection is open (proves flushing),
	// not when the handler eventually returns.
	s.queueHub.publish(station)
	if data := waitForEvent(t, reader, "queue"); !strings.Contains(data, station) {
		t.Fatalf("queue event data = %q, want station id", data)
	}
}

// TestQueueStreamOutlivesWriteTimeout mirrors the production server's 30s
// WriteTimeout and proves a stream still delivers events after that window.
func TestQueueStreamOutlivesWriteTimeout(t *testing.T) {
	if testing.Short() {
		t.Skip("takes just over 30 seconds")
	}
	const station = "22222222-2222-2222-2222-222222222222"
	ts, s := newStreamTestServer(t, 30*time.Second)
	_, reader, _ := openStream(t, ts, station, 60*time.Second)

	waitForEvent(t, reader, "ready")

	// Without the rolling write deadline the server kills the connection at
	// 30s; with it the keep-alive write refreshes the deadline.
	time.Sleep(31 * time.Second)
	s.queueHub.publish(station)
	waitForEvent(t, reader, "queue")
}
