package queueest

import "testing"

func TestDriftGainLearnsPositiveInnovation(t *testing.T) {
	g := DriftGain{Alpha: 0.5}
	g.Update(10, 20) // 2 riders/min unexplained
	if g.Rate != 2 || g.Samples != 1 {
		t.Fatalf("first sample should snap: %+v", g)
	}
	g.Update(10, 0) // implied 0 -> half way down
	if g.Rate != 1 {
		t.Fatalf("expected EWMA to halve, got %v", g.Rate)
	}
}

func TestDriftGainNeverNegative(t *testing.T) {
	g := DriftGain{Alpha: 1}
	g.Update(5, -50)
	if g.Rate != 0 {
		t.Fatalf("negative drift must clamp to zero, got %v", g.Rate)
	}
}

func TestDriftGainIgnoresBadInput(t *testing.T) {
	g := DriftGain{}
	g.Update(0, 10)
	g.Update(-1, 10)
	if g.Samples != 0 {
		t.Fatalf("non-positive dt must be ignored: %+v", g)
	}
	var nilGain *DriftGain
	if nilGain.RateNow() != 0 {
		t.Fatalf("nil gain should read zero")
	}
	g.Update(2, 4) // alpha defaults to 0.2
	if g.Alpha != 0 {
		t.Fatalf("Update must not persist the default alpha: %+v", g)
	}
	if g.RateNow() != 2 {
		t.Fatalf("unexpected rate %v", g.Rate)
	}
}
