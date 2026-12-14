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
	mu          sync.Mutex
	subs        map[string]map[chan struct{}]struct{}
	userStreams map[string]int
}

// maxStreamsPerUser caps concurrent SSE connections so one client cannot hold
// the server open with an unbounded number of streams.
const maxStreamsPerUser = 3

func newQueueHub() *queueHub {
	return &queueHub{
		subs:        map[string]map[chan struct{}]struct{}{},
		userStreams: map[string]int{},
	}
}

func (h *queueHub) subscribe(stationID, userID string) (<-chan struct{}, func(), bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.userStreams[userID] >= maxStreamsPerUser {
		return nil, nil, false
	}
	h.userStreams[userID]++
	if h.subs[stationID] == nil {
		h.subs[stationID] = map[chan struct{}]struct{}{}
	}
	ch := make(chan struct{}, 1)
	h.subs[stationID][ch] = struct{}{}
	return ch, func() {
		h.mu.Lock()
		delete(h.subs[stationID], ch)
		if len(h.subs[stationID]) == 0 {
			delete(h.subs, stationID)
		}
		h.userStreams[userID]--
		if h.userStreams[userID] <= 0 {
			delete(h.userStreams, userID)
		}
		h.mu.Unlock()
	}, true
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

// streamWriteWindow bounds how long one SSE write may block. The HTTP server
// keeps its 30s WriteTimeout for ordinary requests; a stream refreshes its own
// deadline before every write instead of clearing it, so a live stream keeps
// going while a dead connection still times out.
const streamWriteWindow = 2 * time.Minute

// handleQueueStream streams queue-change signals over server-sent events.
// Auth uses the normal bearer header (the web client reads the stream with
// fetch, not EventSource, so it can send it).
func (s *Server) handleQueueStream(w http.ResponseWriter, r *http.Request) {
	stationID := r.PathValue("id")
	if !validUUID(stationID) {
		httpx.Error(w, httpx.BadRequest("invalid station id"))
		return
	}

	events, unsubscribe, ok := s.queueHub.subscribe(stationID, currentUser(r).ID)
	if !ok {
		w.Header().Set("Retry-After", "30")
		httpx.Error(w, httpx.NewError(http.StatusTooManyRequests, "STREAM_LIMIT", "too many open queue streams"))
		return
	}
	defer unsubscribe()

	// Probe without writing: a failed Flush after the first event could no
	// longer produce a proper error response.
	if !httpx.SupportsFlush(w) {
		httpx.Error(w, httpx.NewError(http.StatusInternalServerError, "STREAM_UNSUPPORTED", "streaming is not supported"))
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	rc := http.NewResponseController(w)
	write := func(chunk string) bool {
		_ = rc.SetWriteDeadline(time.Now().Add(streamWriteWindow))
		if _, err := fmt.Fprint(w, chunk); err != nil {
			return false
		}
		return rc.Flush() == nil
	}

	if !write(fmt.Sprintf("event: ready\ndata: {\"stationId\":%q}\n\n", stationID)) {
		return
	}

	keepAlive := time.NewTicker(20 * time.Second)
	defer keepAlive.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-events:
			if !write(fmt.Sprintf("event: queue\ndata: {\"stationId\":%q}\n\n", stationID)) {
				return
			}
		case <-keepAlive.C:
			if !write(": ping\n\n") {
				return
			}
		}
	}
}
