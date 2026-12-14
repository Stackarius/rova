package legacy

import (
	"testing"
	"time"
)

func TestLineSize(t *testing.T) {
	cases := []struct{ observed, maxKey, active, want int }{
		{0, 0, 0, 0},
		{20, 5, 8, 20},
		{3, 12, 8, 12},
		{3, 2, 9, 9},
	}
	for _, tc := range cases {
		if got := LineSize(tc.observed, tc.maxKey, tc.active); got != tc.want {
			t.Errorf("LineSize(%d,%d,%d) = %d want %d", tc.observed, tc.maxKey, tc.active, got, tc.want)
		}
	}
}

func TestFreshness(t *testing.T) {
	cases := []struct {
		age  time.Duration
		want string
	}{
		{2 * time.Minute, "RECENT"},
		{10 * time.Minute, "AGING"},
		{40 * time.Minute, "STALE"},
	}
	for _, tc := range cases {
		if got := Freshness(tc.age); got != tc.want {
			t.Errorf("Freshness(%v) = %q want %q", tc.age, got, tc.want)
		}
	}
}

func TestEstimateQueueDistance(t *testing.T) {
	if lo, hi := EstimateQueueDistance(0, 0.8); lo != 0 || hi != 0 {
		t.Fatalf("position < 1 should be zero")
	}
	lo, hi := EstimateQueueDistance(11, 0.8)
	// point = 8m -> 6.0 .. 10.0
	if lo != 6 || hi != 10 {
		t.Fatalf("got [%v,%v] want [6,10]", lo, hi)
	}
	if lo, hi := EstimateQueueDistance(11, 0); lo != 6 || hi != 10 {
		t.Fatalf("zero spacing should fall back to 0.8")
	}
}

func TestCalibrateSpacing(t *testing.T) {
	if _, ok := CalibrateSpacing(0.8, 2, 60, 40); ok {
		t.Fatalf("fewer than 3 boardings must not calibrate")
	}
	if s, ok := CalibrateSpacing(0.8, 2, 0, 40); ok || s != 0.8 {
		t.Fatalf("zero window must not calibrate")
	}
	if s, ok := CalibrateSpacing(0, 40, 60, 0); !ok || s <= 0 {
		t.Fatalf("baseline defaults should apply, got %v %v", s, ok)
	}
	fast, _ := CalibrateSpacing(0.8, 120, 60, 40)
	slow, _ := CalibrateSpacing(0.8, 4, 60, 40)
	if !(fast < slow) {
		t.Fatalf("faster throughput should mean denser spacing: fast=%v slow=%v", fast, slow)
	}
}

func TestScoreQueueConfidence(t *testing.T) {
	high := ScoreQueueConfidence(QueueConfidenceInput{
		HasObservation: true, Verified: true, Freshness: "RECENT",
		ActiveCheckIns: 10, ObservedSize: 12, RecentBoardings: 5,
	})
	if high.Level != "HIGH" || high.Score < 70 {
		t.Fatalf("expected HIGH, got %+v", high)
	}
	low := ScoreQueueConfidence(QueueConfidenceInput{Freshness: "STALE", ActiveCheckIns: 0})
	if low.Level != "LOW" {
		t.Fatalf("expected LOW, got %+v", low)
	}
	disagree := ScoreQueueConfidence(QueueConfidenceInput{
		HasObservation: true, Freshness: "RECENT", ActiveCheckIns: 2, ObservedSize: 40,
	})
	found := false
	for _, r := range disagree.Reasons {
		if r == "reported and checked-in sizes differ" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected disagreement reason, got %v", disagree.Reasons)
	}
}

func TestQueueActivity(t *testing.T) {
	if got := QueueActivity(nil); got != "STABLE" {
		t.Fatalf("no history should be stable")
	}
	if got := QueueActivity([]int{10, 6}); got != "GROWING" {
		t.Fatalf("got %q", got)
	}
	if got := QueueActivity([]int{4, 9}); got != "SHRINKING" {
		t.Fatalf("got %q", got)
	}
	if got := QueueActivity([]int{9, 8}); got != "STABLE" {
		t.Fatalf("got %q", got)
	}
}

func TestEstimateWait(t *testing.T) {
	if w := EstimateWait(0, 0, 0, 0); !w.Available || w.PointMinutes != 0 {
		t.Fatalf("empty queue should be a zero wait: %+v", w)
	}
	if w := EstimateWait(10, 0, 0, 0); w.Available || !w.InsufficientTx {
		t.Fatalf("no service rate should be insufficient: %+v", w)
	}
	w := EstimateWait(30, 0, 0, 60) // observed 1 rider/min -> 30 min
	if !w.Available || w.PointMinutes != 30 {
		t.Fatalf("expected 30 min, got %+v", w)
	}
	if w.MinMinutes > w.PointMinutes || w.MaxMinutes < w.PointMinutes {
		t.Fatalf("interval must contain the point: %+v", w)
	}
	mixed := EstimateWait(30, 2, 40, 60)
	if mixed.Confidence != "HIGH" {
		t.Fatalf("observed + buses should be HIGH, got %+v", mixed)
	}
}
