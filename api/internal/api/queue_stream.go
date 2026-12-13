package api

import (
	"fmt"
	"net/http"
	"sync"
	"time"

	"rova/api/internal/httpx"
)

// queueHub fans out "queue changed" signals to SSE subscribers per station.
// It carries no payload: clients refetch the ETagged live endpoint, which is
// coalesced by singleflight anyway.
type queueHub struct {
	mu   sync.Mutex
	subs map[string]map[chan struct{}]struct{}
}

func newQueueHub() *queueHub {
	return &queueHub{subs: map[string]map[chan struct{}]struct{}{}}
}

func (h *queueHub) subscribe(stationID string) (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	h.mu.Lock()
	if h.subs[stationID] == nil {
		h.subs[stationID] = map[chan struct{}]struct{}{}
	}
	h.subs[stationID][ch] = struct{}{}
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		delete(h.subs[stationID], ch)
		if len(h.subs[stationID]) == 0 {
			delete(h.subs, stationID)
		}
		h.mu.Unlock()
	}
}

func (h *queueHub) publish(stationID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs[stationID] {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

// handleQueueStream streams queue-change signals over server-sent events.
// Auth uses the normal bearer header (the web client reads the stream with
// fetch, not EventSource, so it can send it).
func (s *Server) handleQueueStream(w http.ResponseWriter, r *http.Request) {
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		httpx.Error(w, httpx.NewError(http.StatusInternalServerError, "STREAM_UNSUPPORTED", "streaming is not supported"))
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	events, unsubscribe := s.queueHub.subscribe(stationID)
	defer unsubscribe()

	fmt.Fprintf(w, "event: ready\ndata: {\"stationId\":%q}\n\n", stationID)
	flusher.Flush()

	keepAlive := time.NewTicker(20 * time.Second)
	defer keepAlive.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-events:
			fmt.Fprintf(w, "event: queue\ndata: {\"stationId\":%q}\n\n", stationID)
			flusher.Flush()
		case <-keepAlive.C:
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}
