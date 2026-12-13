package api

import "testing"

func TestQueueHubStreamCap(t *testing.T) {
	h := newQueueHub()
	unsubs := []func(){}
	for i := 0; i < maxStreamsPerUser; i++ {
		_, unsub, ok := h.subscribe("station-1", "user-1")
		if !ok {
			t.Fatalf("stream %d should be allowed", i)
		}
		unsubs = append(unsubs, unsub)
	}
	if _, _, ok := h.subscribe("station-1", "user-1"); ok {
		t.Fatal("one past the cap must be rejected")
	}
	unsubs[0]()
	if _, unsub, ok := h.subscribe("station-1", "user-1"); !ok {
		t.Fatal("closing a stream must free a slot")
	} else {
		unsub()
	}
}

func TestQueueHubPublishesToSubscribers(t *testing.T) {
	h := newQueueHub()
	events, unsub, ok := h.subscribe("station-1", "user-1")
	if !ok {
		t.Fatal("subscribe failed")
	}
	defer unsub()
	h.publish("station-1")
	select {
	case <-events:
	default:
		t.Fatal("subscriber should receive the published signal")
	}
}
