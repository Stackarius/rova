package api

import "testing"

func TestPasscodeProblem(t *testing.T) {
	cases := []struct {
		passcode string
		ok       bool
	}{
		{"1234", true},
		{"92653", true},
		{"482915", true},
		{"", false},
		{"123", false},
		{"1234567", false},
		{"12a4", false},
		{"0000", false},
		{"777777", false},
	}
	for _, tc := range cases {
		problem := passcodeProblem(tc.passcode)
		if tc.ok && problem != "" {
			t.Errorf("passcode %q should be accepted, got %q", tc.passcode, problem)
		}
		if !tc.ok && problem == "" {
			t.Errorf("passcode %q should be rejected", tc.passcode)
		}
	}
}
