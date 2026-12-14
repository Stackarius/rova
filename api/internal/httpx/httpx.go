package httpx

import (
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// APIError is a structured, client-safe error.
type APIError struct {
	Status  int
	Code    string
	Message string
	Details any
}

func (e *APIError) Error() string { return e.Message }

// NewError constructs an APIError.
func NewError(status int, code, msg string) *APIError {
	return &APIError{Status: status, Code: code, Message: msg}
}

// BadRequest is a convenience constructor.
func BadRequest(msg string) *APIError { return NewError(http.StatusBadRequest, "BAD_REQUEST", msg) }

// NotFound is a convenience constructor.
func NotFound(msg string) *APIError { return NewError(http.StatusNotFound, "NOT_FOUND", msg) }

// Conflict is a convenience constructor.
func Conflict(msg string) *APIError { return NewError(http.StatusConflict, "CONFLICT", msg) }

// Unauthorized is a convenience constructor.
func Unauthorized(msg string) *APIError {
	return NewError(http.StatusUnauthorized, "UNAUTHORIZED", msg)
}

// Forbidden is a convenience constructor.
func Forbidden(msg string) *APIError { return NewError(http.StatusForbidden, "FORBIDDEN", msg) }

// JSON writes a JSON response.
func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v == nil {
		return
	}
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("encode response: %v", err)
	}
}

// JSONCached writes a JSON response with a strong ETag and honours
// If-None-Match, so polled endpoints can answer 304 with no body.
func JSONCached(w http.ResponseWriter, r *http.Request, status int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		Error(w, err)
		return
	}
	body = append(body, '\n')
	sum := sha256.Sum256(body)
	etag := `"` + hex.EncodeToString(sum[:16]) + `"`

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, no-cache")
	if match := r.Header.Get("If-None-Match"); match != "" && strings.Contains(match, etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.WriteHeader(status)
	if _, err := w.Write(body); err != nil {
		log.Printf("write response: %v", err)
	}
}

// Error writes a structured error response.
func Error(w http.ResponseWriter, err error) {
	var apiErr *APIError
	if errors.As(err, &apiErr) {
		body := map[string]any{
			"error": map[string]any{"code": apiErr.Code, "message": apiErr.Message},
		}
		if apiErr.Details != nil {
			body["error"].(map[string]any)["details"] = apiErr.Details
		}
		JSON(w, apiErr.Status, body)
		return
	}
	log.Printf("unhandled error: %v", err)
	JSON(w, http.StatusInternalServerError, map[string]any{
		"error": map[string]any{"code": "INTERNAL", "message": "internal server error"},
	})
}

// Decode reads a JSON body with a size limit.
func Decode(r *http.Request, dst any) error {
	defer r.Body.Close()
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return BadRequest("invalid JSON body: " + err.Error())
	}
	return nil
}

// Middleware type alias.
type Middleware func(http.Handler) http.Handler

// SupportsFlush reports whether w, or any writer it unwraps to, can flush.
// It mirrors how http.ResponseController finds Flush without committing a
// response header the way a probe Flush would.
func SupportsFlush(w http.ResponseWriter) bool {
	for w != nil {
		if _, ok := w.(http.Flusher); ok {
			return true
		}
		u, ok := w.(interface{ Unwrap() http.ResponseWriter })
		if !ok {
			return false
		}
		w = u.Unwrap()
	}
	return false
}

// Chain applies middleware in order (outermost first).
func Chain(h http.Handler, mws ...Middleware) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

// Recover catches panics.
func Recover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("panic: %v", rec)
				JSON(w, http.StatusInternalServerError, map[string]any{
					"error": map[string]any{"code": "INTERNAL", "message": "internal server error"},
				})
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// Logger logs request method, path, status, and duration.
func Logger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		log.Printf("%s %s -> %d (%s)", r.Method, r.URL.Path, sw.status, time.Since(start).Round(time.Millisecond))
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

// Unwrap exposes the underlying writer so http.ResponseController can reach
// Flush and SetWriteDeadline through the logging wrapper.
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// CORS allows configured origins for the API.
func CORS(allowed []string) Middleware {
	set := make(map[string]bool, len(allowed))
	for _, o := range allowed {
		set[strings.TrimRight(o, "/")] = true
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := strings.TrimRight(r.Header.Get("Origin"), "/")
			if origin != "" && set[origin] {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization,Content-Type")
				w.Header().Set("Access-Control-Max-Age", "600")
			}
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

var gzipPool = sync.Pool{
	New: func() any { return gzip.NewWriter(io.Discard) },
}

// gzipResponseWriter compresses only compressible responses. The decision is
// made at WriteHeader time, after handlers have set their Content-Type.
type gzipResponseWriter struct {
	http.ResponseWriter
	writer      *gzip.Writer
	wroteHeader bool
	compress    bool
}

func (g *gzipResponseWriter) WriteHeader(code int) {
	if g.wroteHeader {
		return
	}
	g.wroteHeader = true
	if code >= 200 && code != http.StatusNoContent && code != http.StatusNotModified &&
		isCompressible(g.Header().Get("Content-Type")) {
		g.compress = true
		g.Header().Set("Content-Encoding", "gzip")
		g.Header().Add("Vary", "Accept-Encoding")
		g.Header().Del("Content-Length")
	}
	g.ResponseWriter.WriteHeader(code)
}

func (g *gzipResponseWriter) Write(b []byte) (int, error) {
	if !g.wroteHeader {
		if g.Header().Get("Content-Type") == "" {
			g.Header().Set("Content-Type", http.DetectContentType(b))
		}
		g.WriteHeader(http.StatusOK)
	}
	if g.compress {
		return g.writer.Write(b)
	}
	return g.ResponseWriter.Write(b)
}

// Unwrap exposes the underlying writer to http.ResponseController.
func (g *gzipResponseWriter) Unwrap() http.ResponseWriter { return g.ResponseWriter }

// Gzip compresses JSON/text responses for clients that accept it. The writer is
// pooled, so per-request allocations stay flat under load.
func Gzip(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		gz := gzipPool.Get().(*gzip.Writer)
		gz.Reset(w)
		gw := &gzipResponseWriter{ResponseWriter: w, writer: gz}
		defer func() {
			if gw.compress {
				_ = gz.Close()
			}
			gzipPool.Put(gz)
		}()
		next.ServeHTTP(gw, r)
	})
}

func isCompressible(contentType string) bool {
	contentType = strings.ToLower(contentType)
	// Server-sent events are written incrementally and must reach the client
	// immediately; buffering them through gzip would delay or stall events.
	if strings.HasPrefix(contentType, "text/event-stream") {
		return false
	}
	for _, prefix := range []string{
		"application/json",
		"application/xml",
		"application/javascript",
		"text/",
		"image/svg+xml",
	} {
		if strings.HasPrefix(contentType, prefix) {
			return true
		}
	}
	return false
}

// RateLimiter is a simple in-memory fixed-window limiter per key (IP).
type RateLimiter struct {
	mu        sync.Mutex
	window    time.Duration
	limit     int
	buckets   map[string]*bucket
	lastSweep time.Time
}

type bucket struct {
	count int
	reset time.Time
}

// NewRateLimiter creates a limiter allowing `limit` requests per window per key.
func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	return &RateLimiter{window: window, limit: limit, buckets: map[string]*bucket{}}
}

// Allow reports whether the key is within its limit.
func (rl *RateLimiter) Allow(key string) bool {
	ok, _ := rl.allow(key)
	return ok
}

// allow reports whether the key is within its limit and, when it is not, how
// long the caller should wait before retrying.
func (rl *RateLimiter) allow(key string) (bool, time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := time.Now()
	rl.evictLocked(now)
	b, ok := rl.buckets[key]
	if !ok || now.After(b.reset) {
		rl.buckets[key] = &bucket{count: 1, reset: now.Add(rl.window)}
		return true, 0
	}
	if b.count >= rl.limit {
		return false, time.Until(b.reset)
	}
	b.count++
	return true, 0
}

// evictLocked drops expired buckets so the map doesn't grow without bound when
// many distinct clients hit the API. Sweeps at most once per window.
func (rl *RateLimiter) evictLocked(now time.Time) {
	interval := rl.window
	if interval <= 0 {
		interval = time.Minute
	}
	if now.Sub(rl.lastSweep) < interval {
		return
	}
	rl.lastSweep = now
	for key, b := range rl.buckets {
		if now.After(b.reset) {
			delete(rl.buckets, key)
		}
	}
}

func requestIP(r *http.Request) string {
	ip := r.RemoteAddr
	if i := strings.LastIndex(ip, ":"); i > 0 {
		ip = ip[:i]
	}
	return ip
}

// Middleware applies rate limiting keyed by client IP and path, so a noisy
// endpoint does not consume the budget of the rest of the API.
func (rl *RateLimiter) Middleware(next http.Handler) http.Handler {
	return rl.middleware(func(r *http.Request) string {
		return requestIP(r) + ":" + r.URL.Path
	})(next)
}

// GlobalMiddleware limits all requests from one client IP together.
func (rl *RateLimiter) GlobalMiddleware(next http.Handler) http.Handler {
	return rl.middleware(requestIP)(next)
}

func (rl *RateLimiter) middleware(key func(*http.Request) string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			allowed, retryAfter := rl.allow(key(r))
			if !allowed {
				seconds := int(retryAfter.Seconds() + 0.999)
				if seconds < 1 {
					seconds = 1
				}
				w.Header().Set("Retry-After", strconv.Itoa(seconds))
				JSON(w, http.StatusTooManyRequests, map[string]any{
					"error": map[string]any{"code": "RATE_LIMITED", "message": "too many requests, please slow down"},
				})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
