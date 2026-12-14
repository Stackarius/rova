package queueest

import (
	"testing"
	"time"
)

func TestLambdaProfileFallsBackUntilEnoughSamples(t *testing.T) {
	p := NewLambdaProfile(0.5, 3, 0.5)
	station := "st-1"
	t0 := time.Date(2026, 1, 5, 8, 10, 0, 0, time.UTC)

	if got := p.Rate(station, t0); got != 0.5 {
		t.Fatalf("expected fallback rate, got %v", got)
	}
	p.Update(station, t0, 2)
	p.Update(station, t0, 2)
	if got := p.Rate(station, t0); got != 0.5 {
		t.Fatalf("should still fall back with 2 samples, got %v", got)
	}
	p.Update(station, t0, 2)
	if got := p.Rate(station, t0); got <= 0.5 {
		t.Fatalf("learned rate should exceed fallback, got %v", got)
	}
}

func TestLambdaProfileBucketsByHourAndWeekday(t *testing.T) {
	p := NewLambdaProfile(1, 1, 0)
	monday8 := time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
	monday9 := monday8.Add(time.Hour)
	p.Update("s", monday8, 2)
	if p.Rate("s", monday8) != 2 {
		t.Fatalf("hour 8 rate missing")
	}
	if p.Rate("s", monday9) != 0 {
		t.Fatalf("hour 9 should be empty")
	}
	p.Update("s", monday8.AddDate(0, 0, 7), 5) // next Monday, same bucket
	if p.Rate("s", monday8) != 5 {
		t.Fatalf("same weekday/hour should share a bucket, got %v", p.Rate("s", monday8))
	}
	if p.Rate("other", monday8) != 0 {
		t.Fatalf("stations must not share buckets")
	}
}

func TestLambdaProfileObserveJoinLearnsRate(t *testing.T) {
	p := NewLambdaProfile(1, 1, 0)
	t0 := time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
	p.ObserveJoin("s", t0)
	p.ObserveJoin("s", t0.Add(30*time.Second)) // 2 arrivals per minute
	if got := p.Rate("s", t0); got < 1.9 || got > 2.1 {
		t.Fatalf("expected ~2/min from a 30s gap, got %v", got)
	}
	p.ObserveJoin("s", t0.Add(30*time.Second+5*time.Hour)) // implausible gap ignored
}

func TestLambdaProfileHandlesNilAndBadInput(t *testing.T) {
	var p *LambdaProfile
	p.Update("s", time.Now(), 1)
	p.ObserveJoin("s", time.Now())
	if p.Rate("s", time.Now()) != 0 {
		t.Fatalf("nil profile must return zero rate")
	}
	np := NewLambdaProfile(-1, 0, -1)
	if np.Alpha != 0.2 || np.MinSamples != 1 || np.Default != 0 {
		t.Fatalf("constructor should sanitize inputs: %+v", np)
	}
	np.Update("s", time.Now(), -5) // negative sample ignored
	if len(np.Cells) != 0 {
		t.Fatalf("negative rate must not create a cell")
	}
	fromParams := NewLambdaProfileFromParams(DefaultParams())
	if fromParams.Default != DefaultParams().DefaultLambdaPerMin {
		t.Fatalf("profile from params has wrong default")
	}
}
