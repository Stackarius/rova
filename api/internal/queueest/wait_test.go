package queueest

import (
	"math"
	"math/rand"
	"testing"
	"time"
)

func TestSimulateWaitZeroAhead(t *testing.T) {
	r := SimulateWait(WaitInput{Ahead: 0}, rand.New(rand.NewSource(1)))
	if !r.Available || r.P50 != 0 {
		t.Fatalf("zero ahead should wait zero: %+v", r)
	}
}

func TestSimulateWaitDeterministicAndOrdered(t *testing.T) {
	in := WaitInput{
		Ahead:    12,
		Capacity: 40,
		Headway:  Exponential{Mean: 8},
		Load:     Uniform{Min: 0.6, Max: 1},
		Samples:  500,
	}
	a := SimulateWait(in, rand.New(rand.NewSource(42)))
	b := SimulateWait(in, rand.New(rand.NewSource(42)))
	if a != b {
		t.Fatalf("same seed must give the same result: %+v vs %+v", a, b)
	}
	if !a.Available || !(a.P10 <= a.P50 && a.P50 <= a.P90) {
		t.Fatalf("percentiles must be ordered: %+v", a)
	}
	if a.P50 < 0 {
		t.Fatalf("wait cannot be negative: %+v", a)
	}
	if r := SimulateWait(in, nil); !r.Available {
		t.Fatalf("nil rng should fall back to a default source")
	}
}

func TestSimulateWaitBusETAs(t *testing.T) {
	in := WaitInput{
		Ahead:    5,
		Capacity: 40,
		Load:     Uniform{Min: 1, Max: 1},
		Samples:  100,
		Buses:    []BusETA{{MinutesFromNow: 3, Capacity: 40}},
	}
	r := SimulateWait(in, rand.New(rand.NewSource(1)))
	if !r.Available || r.P50 != 3 {
		t.Fatalf("rider should board the first bus at 3 min, got %+v", r)
	}
}

func TestSimulateWaitMoreCapacityWaitsLess(t *testing.T) {
	base := WaitInput{Ahead: 20, Capacity: 40, Headway: Exponential{Mean: 10}, Load: Uniform{Min: 0.6, Max: 1}, Samples: 400}
	small := base
	small.Capacity = 10
	big := base
	big.Capacity = 80
	rs := SimulateWait(small, rand.New(rand.NewSource(3)))
	rb := SimulateWait(big, rand.New(rand.NewSource(3)))
	if !(rs.P50 > rb.P50) {
		t.Fatalf("smaller buses should wait longer: small=%v big=%v", rs.P50, rb.P50)
	}
}

func TestQueueClearTime(t *testing.T) {
	if got := QueueClearTime(0, 1, 2); got.Minutes != 0 || got.NotClearing {
		t.Fatalf("empty queue clears immediately: %+v", got)
	}
	got := QueueClearTime(12, 1, 3)
	if got.NotClearing || math.Abs(got.Minutes-6) > 1e-9 {
		t.Fatalf("expected 6 min, got %+v", got)
	}
	if got := QueueClearTime(12, 2, 2.1); !got.NotClearing {
		t.Fatalf("mu <= 1.1*lambda must be not clearing: %+v", got)
	}
	if got := QueueClearTime(12, 2, 0); !got.NotClearing {
		t.Fatalf("zero service must be not clearing: %+v", got)
	}
}

func TestServiceFromBoardings(t *testing.T) {
	p := DefaultParams()
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	prior := ServiceFromBoardings(nil, now, time.Hour, p)
	if prior.Calibrated || prior.Samples != 0 || prior.MuPerMin <= 0 {
		t.Fatalf("expected capacity prior, got %+v", prior)
	}

	many := []time.Time{
		now.Add(-50 * time.Minute), now.Add(-40 * time.Minute), now.Add(-10 * time.Minute),
		now.Add(-5 * time.Minute), now.Add(-time.Minute),
	}
	cal := ServiceFromBoardings(many, now, time.Hour, p)
	if !cal.Calibrated || cal.Samples != 5 {
		t.Fatalf("expected calibrated model, got %+v", cal)
	}
	if math.Abs(cal.MuPerMin-5.0/60) > 1e-9 {
		t.Fatalf("mu = samples/window, got %v", cal.MuPerMin)
	}
	old := ServiceFromBoardings([]time.Time{now.Add(-3 * time.Hour)}, now, time.Hour, p)
	if old.Samples != 0 {
		t.Fatalf("boardings outside the window must be ignored: %+v", old)
	}
}

func TestDistributionSamples(t *testing.T) {
	rng := rand.New(rand.NewSource(9))
	for i := 0; i < 100; i++ {
		if u := (Uniform{Min: 2, Max: 4}).Sample(rng); u < 2 || u > 4 {
			t.Fatalf("uniform out of range: %v", u)
		}
		if n := (Normal{Mean: 5, SD: 1}).Sample(rng); n < 0 {
			t.Fatalf("normal must be truncated at zero: %v", n)
		}
		if e := (Exponential{Mean: 3}).Sample(rng); e < 0 {
			t.Fatalf("exponential must be non-negative: %v", e)
		}
	}
	if (Uniform{Min: 2, Max: 2}).Sample(rng) != 2 {
		t.Fatalf("degenerate uniform should return min")
	}
	if (Normal{Mean: 3}).Sample(rng) != 3 {
		t.Fatalf("zero-sd normal should return the mean")
	}
	if (Exponential{Mean: 0}).Sample(rng) != 0 {
		t.Fatalf("zero-mean exponential should return zero")
	}
}
