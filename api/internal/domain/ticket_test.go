package domain

import (
	"testing"
	"time"
)

func TestIsTicketExpired(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	past := now.Add(-time.Minute)
	future := now.Add(time.Minute)

	cases := []struct {
		name      string
		status    TicketStatus
		expiresAt *time.Time
		want      bool
	}{
		{"active before expiry", TicketActive, &future, false},
		{"active exactly at expiry", TicketActive, &now, true},
		{"active after expiry", TicketActive, &past, true},
		{"active without expiry is valid until used", TicketActive, nil, false},
		{"in-use after expiry is completable", TicketInUse, &past, false},
		{"redeemed is never expired", TicketRedeemed, &past, false},
		{"cancelled is not active", TicketCancelled, &past, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := IsTicketExpired(tc.status, tc.expiresAt, now); got != tc.want {
				t.Fatalf("IsTicketExpired = %v, want %v", got, tc.want)
			}
		})
	}
}
