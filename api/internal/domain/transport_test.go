package domain

import (
	"testing"
	"time"
)

func TestTransportFreshness(t *testing.T) {
	now := time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) *time.Time {
		v := now.Add(-d)
		return &v
	}
	cases := []struct {
		name      string
		updatedAt *time.Time
		want      string
	}{
		{"never reported", nil, FreshnessNoData},
		{"zero time", &time.Time{}, FreshnessNoData},
		{"just now", ago(0), FreshnessRecent},
		{"10 minutes", ago(10 * time.Minute), FreshnessRecent},
		{"16 minutes", ago(16 * time.Minute), FreshnessAging},
		{"1 hour", ago(time.Hour), FreshnessAging},
		{"61 minutes", ago(61 * time.Minute), FreshnessStale},
		{"future timestamp clamps to recent", func() *time.Time { v := now.Add(5 * time.Minute); return &v }(), FreshnessRecent},
	}
	for _, tc := range cases {
		if got := TransportFreshness(tc.updatedAt, now); got != tc.want {
			t.Errorf("%s: got %s, want %s", tc.name, got, tc.want)
		}
	}
}

func TestDeriveAvailability(t *testing.T) {
	now := time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)
	recent := now.Add(-5 * time.Minute)
	aging := now.Add(-30 * time.Minute)
	stale := now.Add(-2 * time.Hour)

	cases := []struct {
		name     string
		active   bool
		reported ServiceStatus
		vehicles int
		updated  *time.Time
		want     Availability
		wantAge  string
	}{
		{"available with buses", true, ServiceAvailable, 4, &recent, AvailabilityAvailable, FreshnessRecent},
		{"single bus is limited", true, ServiceAvailable, 1, &recent, AvailabilityLimited, FreshnessRecent},
		{"provider says limited", true, ServiceLimited, 6, &recent, AvailabilityLimited, FreshnessRecent},
		{"provider says unavailable", true, ServiceUnavailable, 6, &recent, AvailabilityUnavailable, FreshnessRecent},
		{"no vehicles", true, ServiceAvailable, 0, &recent, AvailabilityUnavailable, FreshnessRecent},
		{"negative vehicles clamps", true, ServiceAvailable, -3, &recent, AvailabilityUnavailable, FreshnessRecent},
		{"inactive service", false, ServiceAvailable, 4, &recent, AvailabilityUnavailable, FreshnessRecent},
		{"aging report still counts", true, ServiceAvailable, 4, &aging, AvailabilityAvailable, FreshnessAging},
		{"stale report is unknown", true, ServiceAvailable, 4, &stale, AvailabilityUnknown, FreshnessStale},
		{"never reported is unknown", true, ServiceAvailable, 4, nil, AvailabilityUnknown, FreshnessNoData},
	}
	for _, tc := range cases {
		got, freshness := DeriveAvailability(tc.active, tc.reported, tc.vehicles, tc.updated, now)
		if got != tc.want || freshness != tc.wantAge {
			t.Errorf("%s: got (%s,%s), want (%s,%s)", tc.name, got, freshness, tc.want, tc.wantAge)
		}
	}
}

func TestTransportCategoryValid(t *testing.T) {
	for _, c := range []TransportCategory{CategoryCampusBus, CategoryTownGboro, CategoryCab, CategoryKeke, CategoryOther} {
		if !c.Valid() {
			t.Errorf("%s should be valid", c)
		}
		if c.Label() == "" {
			t.Errorf("%s needs a label", c)
		}
	}
	if TransportCategory("ROCKET").Valid() {
		t.Error("unknown category must be invalid")
	}
	if ServiceStatus("MAYBE").Valid() {
		t.Error("unknown status must be invalid")
	}
}
