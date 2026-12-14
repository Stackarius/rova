package queueest

import "testing"

func TestAheadAtJoinClampsToTrackedAndMean(t *testing.T) {
	cases := []struct {
		name     string
		claimed  int
		tracked  int
		mean     float64
		expected int
	}{
		{"within bounds", 6, 3, 10, 5},
		{"claimed above mean", 30, 3, 10, 10},
		{"claimed below tracked", 2, 4, 10, 4},
		{"tracked above mean is capped by mean", 2, 4, 1, 1},
		{"claimed zero clamps to one", 0, 0, 10, 0},
		{"fractional mean rounds up", 5, 0, 3.2, 4},
		{"negative tracked", 5, -2, 10, 4},
		{"zero mean", 5, 0, 0, 0},
	}
	for _, tc := range cases {
		if got := AheadAtJoin(tc.claimed, tc.tracked, tc.mean); got != tc.expected {
			t.Errorf("%s: got %d want %d", tc.name, got, tc.expected)
		}
	}
}

func TestPeopleAhead(t *testing.T) {
	if got := PeopleAhead(10, 3, 2); got != 5 {
		t.Fatalf("got %d want 5", got)
	}
	if got := PeopleAhead(2, 5, 5); got != 0 {
		t.Fatalf("must floor at zero, got %d", got)
	}
	if got := AheadAfterCorrection(3, 0, 20); got != 2 {
		t.Fatalf("correction reset: got %d", got)
	}
}

func TestPositionInterval(t *testing.T) {
	lo, hi := PositionInterval(10, 4, 1.28)
	if lo > 11 || hi < 11 {
		t.Fatalf("position interval should contain position 11: [%d,%d]", lo, hi)
	}
	if lo < 1 {
		t.Fatalf("positions are 1-based, got lo %d", lo)
	}
}

func TestDepartureSemantics(t *testing.T) {
	delta, ahead := DepartureSemantics(5, 8)
	if delta != -1 || ahead != -1 {
		t.Fatalf("rider behind should move up: %d %d", delta, ahead)
	}
	delta, ahead = DepartureSemantics(5, 3)
	if delta != -1 || ahead != 0 {
		t.Fatalf("rider ahead should be unchanged: %d %d", delta, ahead)
	}
}
