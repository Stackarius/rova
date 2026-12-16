package api

import (
	"testing"
	"time"

	"rova/api/internal/queueest"
)

func minutesAgo(now time.Time, minutes float64) *time.Time {
	at := now.Add(-time.Duration(minutes * float64(time.Minute)))
	return &at
}

func TestEstimateLiveQueueTrustsVerifiedCount(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	est := estimateLiveQueue(queueEstimateInput{
		Now:    now,
		Line:   queueLine{ActiveCount: 3, Observed: 20, ObservedAt: minutesAgo(now, 0), Verified: true},
		Params: queueest.DefaultParams(),
	})
	if est.Size < 19 || est.Size > 20 {
		t.Fatalf("verified count should dominate the prior, got size %d (mean %.1f)", est.Size, est.Mean)
	}
	if !(est.MinSize <= est.Mean && est.Mean <= est.MaxSize) {
		t.Fatalf("interval must contain the mean: %+v", est)
	}
}

func TestEstimateLiveQueueTrackedIsFloor(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	est := estimateLiveQueue(queueEstimateInput{
		Now:    now,
		Line:   queueLine{ActiveCount: 8, MaxSortKey: 12},
		Params: queueest.DefaultParams(),
	})
	if est.Size != 12 {
		t.Fatalf("size can't be below the furthest claimed place, got %d", est.Size)
	}
}

func TestEstimateLiveQueueBoardingsShrinkStaleCount(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	boarded := []time.Time{
		now.Add(-20 * time.Minute), now.Add(-15 * time.Minute),
		now.Add(-10 * time.Minute), now.Add(-5 * time.Minute),
	}
	est := estimateLiveQueue(queueEstimateInput{
		Now:     now,
		Line:    queueLine{ActiveCount: 3, Observed: 20, ObservedAt: minutesAgo(now, 30), Verified: true},
		Signals: queueSignals{BoardedTimes: boarded},
		Params:  queueest.DefaultParams(),
	})
	if est.Size >= 20 {
		t.Fatalf("boardings after the count should shrink the estimate, got %d", est.Size)
	}
}

func TestEstimateLiveQueueWaitOrdered(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	est := estimateLiveQueue(queueEstimateInput{
		Now:            now,
		Line:           queueLine{ActiveCount: 6, Observed: 25, ObservedAt: minutesAgo(now, 2)},
		AvailableBuses: 3,
		AvgCapacity:    18,
		Params:         queueest.DefaultParams(),
	})
	w := est.Wait
	if !w.Available || w.InsufficientTx {
		t.Fatalf("expected a simulated wait, got %+v", w)
	}
	if w.MinMinutes > w.PointMinutes || w.PointMinutes > w.MaxMinutes {
		t.Fatalf("wait range not ordered: %+v", w)
	}
	if w.ThroughputPPH <= 0 {
		t.Fatalf("expected a positive throughput, got %+v", w)
	}
}

func TestEstimateLiveQueueNoEvidenceNoWait(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	est := estimateLiveQueue(queueEstimateInput{
		Now:    now,
		Line:   queueLine{ActiveCount: 4},
		Params: queueest.DefaultParams(),
	})
	if est.Wait.Available || !est.Wait.InsufficientTx {
		t.Fatalf("no boardings and no buses must be insufficient: %+v", est.Wait)
	}
}

func TestEstimateLiveQueueIsDeterministic(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	in := queueEstimateInput{
		Now:            now,
		Line:           queueLine{ActiveCount: 5, Observed: 18, ObservedAt: minutesAgo(now, 3)},
		AvailableBuses: 2,
		AvgCapacity:    40,
		Params:         queueest.DefaultParams(),
	}
	a := estimateLiveQueue(in)
	b := estimateLiveQueue(in)
	if a != b {
		t.Fatalf("same input must give the same estimate: %+v vs %+v", a, b)
	}
}
