package queueest

import (
	"math"
	"math/rand"
	"testing"
	"time"
)

func testParams() Params {
	return DefaultParams()
}

func TestPredictAddsArrivalsAndNoiseNotService(t *testing.T) {
	p := testParams()
	t0 := time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
	s := State{Mean: 10, Var: 1, UpdatedAt: t0}

	got := Predict(s, t0.Add(2*time.Minute), 1.5, 3, p)

	if math.Abs(got.Mean-13) > 1e-9 {
		t.Fatalf("mean: got %v want 13 (mu must not be subtracted)", got.Mean)
	}
	if math.Abs(got.Var-(1+(1.5+3)*2)) > 1e-9 {
		t.Fatalf("var: got %v want %v", got.Var, 1+(1.5+3)*2)
	}
	if !got.UpdatedAt.Equal(t0.Add(2 * time.Minute)) {
		t.Fatalf("updatedAt not advanced")
	}
}

func TestPredictIgnoresNonPositiveDtAndNegativeRates(t *testing.T) {
	p := testParams()
	t0 := time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
	s := State{Mean: 5, Var: 2, UpdatedAt: t0}

	same := Predict(s, t0, 1, 1, p)
	if same != s {
		t.Fatalf("zero dt should be a no-op, got %+v", same)
	}
	got := Predict(s, t0.Add(time.Minute), -3, -2, p)
	if got.Mean != 5 || got.Var != 2 {
		t.Fatalf("negative rates should not change state, got %+v", got)
	}
}

func TestBoardedAndLeft(t *testing.T) {
	p := testParams()
	s := State{Mean: 3, Var: 1}

	b := Boarded(s, 2, p)
	if b.Mean != 1 {
		t.Fatalf("boarded mean: got %v want 1", b.Mean)
	}
	if b.Var != 1+2*p.BoardedVarPerRider {
		t.Fatalf("boarded var: got %v", b.Var)
	}

	floor := Boarded(State{Mean: 1, Var: 1}, 5, p)
	if floor.Mean != 0 {
		t.Fatalf("boarded mean must floor at zero, got %v", floor.Mean)
	}

	l := Left(s, 2)
	if l.Mean != 1 || l.Var != 1 {
		t.Fatalf("left: got %+v", l)
	}
	if Left(s, -1) != s || Boarded(s, 0, p) != s {
		t.Fatalf("non-positive counts must be no-ops")
	}
}

func TestArrivedAndClampTracked(t *testing.T) {
	s := Arrived(State{Mean: 1, Var: 1}, 2)
	if s.Mean != 3 {
		t.Fatalf("arrived: got %v", s.Mean)
	}
	if Arrived(s, -2) != s {
		t.Fatalf("negative arrivals must be a no-op")
	}
	c := ClampTracked(State{Mean: 1, Var: 1}, 4)
	if c.Mean != 4 {
		t.Fatalf("clamp: got %v want 4", c.Mean)
	}
	if ClampTracked(State{Mean: 6, Var: 1}, 4).Mean != 6 {
		t.Fatalf("clamp must not lower the mean")
	}
	if ClampTracked(State{Mean: 0, Var: 1}, -3).Mean != 0 {
		t.Fatalf("negative tracked count must clamp to zero")
	}
}

func TestObserveHugeNoiseBarelyMoves(t *testing.T) {
	p := testParams()
	s := State{Mean: 10, Var: 4}
	got := Observe(s, 100, 1e9, p)
	if math.Abs(got.Mean-10) > 0.01 {
		t.Fatalf("huge r should barely move the mean, got %v", got.Mean)
	}
}

func TestObserveTinyNoiseSnaps(t *testing.T) {
	p := testParams()
	s := State{Mean: 10, Var: 4}
	got := Observe(s, 3, 1e-9, p)
	if math.Abs(got.Mean-3) > 1e-3 {
		t.Fatalf("tiny r should snap to z, got %v", got.Mean)
	}
	if got.Var < p.VarFloor {
		t.Fatalf("var must respect the floor, got %v", got.Var)
	}
}

func TestObserveClampsNegativeObservation(t *testing.T) {
	p := testParams()
	got := Observe(State{Mean: 2, Var: 1}, -5, 1, p)
	if got.Mean < 0 {
		t.Fatalf("mean must stay non-negative, got %v", got.Mean)
	}
}

func TestIntervalContainsMeanAndFloorsAtZero(t *testing.T) {
	s := State{Mean: 3, Var: 4}
	lo, hi := Interval(s, 1.28)
	if lo > s.Mean || hi < s.Mean {
		t.Fatalf("interval must contain the mean: [%v,%v]", lo, hi)
	}
	lo, _ = Interval(State{Mean: 0.1, Var: 100}, 2)
	if lo != 0 {
		t.Fatalf("interval must floor at zero, got %v", lo)
	}
	if l, h := Interval(s, -1); l != s.Mean || h != s.Mean {
		t.Fatalf("negative z should collapse to the mean")
	}
}

// TestInvariants replays random event sequences and checks the invariants that
// must hold for any input.
func TestInvariants(t *testing.T) {
	p := testParams()
	rng := rand.New(rand.NewSource(7))
	t0 := time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)
	for run := 0; run < 100; run++ {
		s := NewState(t0, p)
		now := t0
		for step := 0; step < 50; step++ {
			now = now.Add(time.Duration(rng.Intn(90)+1) * time.Second)
			switch rng.Intn(5) {
			case 0:
				s = Predict(s, now, rng.Float64()*3, rng.Float64()*3, p)
			case 1:
				s = Arrived(s, rng.Intn(3))
			case 2:
				s = Boarded(s, rng.Intn(3), p)
			case 3:
				s = Left(s, rng.Intn(3))
			case 4:
				z := rng.Float64() * 50
				r := 0.1 + rng.Float64()*30
				s = Observe(s, z, r, p)
			}
			if s.Mean < 0 {
				t.Fatalf("run %d: negative mean %v", run, s.Mean)
			}
			if s.Var < p.VarFloor {
				t.Fatalf("run %d: variance below floor: %v", run, s.Var)
			}
			lo, hi := Interval(s, 1.28)
			if lo > s.Mean || hi < s.Mean {
				t.Fatalf("run %d: interval [%v,%v] does not contain mean %v", run, lo, hi, s.Mean)
			}
		}
	}
}

// TestPredictIsTimeAdditive checks that one long Predict equals two short ones.
func TestPredictIsTimeAdditive(t *testing.T) {
	p := testParams()
	t0 := time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)
	s := State{Mean: 5, Var: 2, UpdatedAt: t0}
	once := Predict(s, t0.Add(10*time.Minute), 1.2, 0.8, p)
	twice := Predict(Predict(s, t0.Add(4*time.Minute), 1.2, 0.8, p), t0.Add(10*time.Minute), 1.2, 0.8, p)
	if math.Abs(once.Mean-twice.Mean) > 1e-9 || math.Abs(once.Var-twice.Var) > 1e-9 {
		t.Fatalf("predict not additive: once=%+v twice=%+v", once, twice)
	}
}

func TestParamsApplyEnv(t *testing.T) {
	env := map[string]string{
		"QUEUEEST_OBS_NOISE_VERIFIED":     "4",
		"QUEUEEST_OBS_NOISE_STUDENT":      "16",
		"QUEUEEST_PROCESS_NOISE_SCALE":    "2",
		"QUEUEEST_DEFAULT_LAMBDA_PER_MIN": "1.5",
		"QUEUEEST_DEFAULT_CAPACITY":       "55",
		"QUEUEEST_WAIT_SAMPLES":           "10",
		"QUEUEEST_VAR_FLOOR":              "bad",
	}
	p := DefaultParams().ApplyEnv(func(k string) string { return env[k] })
	if p.ObsNoiseVerified != 4 || p.ObsNoiseStudent != 16 {
		t.Fatalf("noise overrides not applied: %+v", p)
	}
	if p.ProcessNoiseScale != 2 || p.DefaultLambdaPerMin != 1.5 {
		t.Fatalf("scalar overrides not applied: %+v", p)
	}
	if p.DefaultCapacity != 55 || p.WaitSamples != 10 {
		t.Fatalf("int overrides not applied: %+v", p)
	}
	if p.VarFloor != DefaultParams().VarFloor {
		t.Fatalf("invalid override must keep the default, got %v", p.VarFloor)
	}
	if DefaultParams().ApplyEnv(nil) != DefaultParams() {
		t.Fatalf("nil getenv must not change params")
	}
}
