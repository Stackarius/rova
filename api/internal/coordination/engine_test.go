package coordination

import (
	"testing"
	"time"

	"rova/api/internal/domain"
)

var testNow = time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC)

func ago(minutes int) *time.Time {
	t := testNow.Add(-time.Duration(minutes) * time.Minute)
	return &t
}

func find(cands []Candidate, typ RecommendationType) *Candidate {
	for i := range cands {
		if cands[i].Type == typ {
			return &cands[i]
		}
	}
	return nil
}

func has(cands []Candidate, typ RecommendationType) bool { return find(cands, typ) != nil }

// 1. Large queue with increasing demand generates an appropriate recommendation.
func TestLargeGrowingQueueGeneratesCapacityRecommendation(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{{
			ID: "st-1", Name: "SUB",
			QueueSize: 30, HasObservation: true, ObservedAt: ago(3),
			PreviousQueueSize: 20, HasPreviousObservation: true,
			ActiveCheckIns: 10, BoardingsLastHour: 8, JoinsLast15: 6, JoinsPrev15: 2,
		}},
	}
	cands := Evaluate(in, DefaultThresholds())
	rec := find(cands, TypeIncreaseCapacity)
	if rec == nil {
		t.Fatalf("expected an INCREASE_CAPACITY recommendation, got %d candidates", len(cands))
	}
	if rec.Priority != PriorityCritical {
		t.Errorf("priority = %s, want CRITICAL for a large, growing, well-attended queue", rec.Priority)
	}
	if rec.ConfidenceLevel != ConfidenceHigh {
		t.Errorf("confidence = %d (%s), want HIGH", rec.Confidence, rec.ConfidenceLevel)
	}
	if rec.Evidence.QueueTrend != "GROWING" {
		t.Errorf("trend = %q, want GROWING", rec.Evidence.QueueTrend)
	}
	if rec.Evidence.ActiveCheckIns == 0 || rec.Evidence.WaitAvailable == false {
		t.Errorf("evidence should carry check-ins and a wait estimate: %+v", rec.Evidence)
	}
}

// 2. Small, stable queue does not generate unnecessary alerts.
func TestSmallStableQueueProducesNoAlert(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{{
			ID: "st-1", Name: "Library",
			QueueSize: 5, HasObservation: true, ObservedAt: ago(2),
			PreviousQueueSize: 5, HasPreviousObservation: true,
			ActiveCheckIns: 2, BoardingsLastHour: 10,
			AvailableVehicles: 2, AvgCapacity: 40,
		}},
	}
	if cands := Evaluate(in, DefaultThresholds()); len(cands) != 0 {
		t.Fatalf("expected no recommendations, got %+v", cands)
	}
}

// 3. Stale transport availability is treated as UNKNOWN, never as a disruption.
func TestStaleServiceAvailabilityIsUnknown(t *testing.T) {
	updated := testNow.Add(-2 * time.Hour)
	in := Input{
		Now: testNow,
		Services: []ServiceInput{{
			ID: "svc-1", Name: "Gate to SUB", ProviderID: "p-1", ProviderName: "Shuttle",
			ReportedStatus: domain.ServiceUnavailable, Availability: domain.AvailabilityUnknown,
			Freshness: domain.FreshnessStale, StatusUpdatedAt: &updated, Capacity: intPtr(18),
		}},
	}
	cands := Evaluate(in, DefaultThresholds())
	if has(cands, TypeInvestigateServiceDisruption) {
		t.Fatal("a stale/UNKNOWN service must not be reported as a disruption")
	}
	if !has(cands, TypeRequestProviderUpdate) {
		t.Fatal("stale information should produce a provider-update recommendation")
	}
}

// 4. Missing data does not produce false zero-supply conclusions.
func TestMissingObservationIsNotZeroSupply(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{{
			ID: "st-1", Name: "Main Gate",
			HasObservation: false, AvailableVehicles: 0,
		}},
	}
	if has(Evaluate(in, DefaultThresholds()), TypeIncreaseCapacity) {
		t.Fatal("no observation must not be treated as an empty or zero-capacity queue")
	}
}

// 5. A previously available service becoming unavailable triggers disruption.
func TestPreviouslyAvailableServiceNowUnavailable(t *testing.T) {
	updated := testNow.Add(-5 * time.Minute)
	in := Input{
		Now: testNow,
		Services: []ServiceInput{{
			ID: "svc-1", Name: "Main Gate to Ede Road", ProviderID: "p-1", ProviderName: "Town-Gboro",
			ReportedStatus: domain.ServiceUnavailable, Availability: domain.AvailabilityUnavailable,
			Freshness: domain.FreshnessRecent, StatusUpdatedAt: &updated, Capacity: intPtr(14),
		}},
		StatusChanges: []StatusChange{
			{ServiceID: "svc-1", Status: "AVAILABLE", At: testNow.Add(-3 * time.Hour)},
			{ServiceID: "svc-1", Status: "UNAVAILABLE", At: testNow.Add(-10 * time.Minute)},
		},
	}
	rec := find(Evaluate(in, DefaultThresholds()), TypeInvestigateServiceDisruption)
	if rec == nil {
		t.Fatal("expected a disruption recommendation")
	}
	if rec.Priority != PriorityHigh {
		t.Errorf("priority = %s, want HIGH", rec.Priority)
	}
	if rec.Evidence.PreviousStatus != "AVAILABLE" {
		t.Errorf("previous status = %q, want AVAILABLE", rec.Evidence.PreviousStatus)
	}
}

// 6. High demand at one station and low at another triggers fleet review when
// an eligible managed vehicle exists.
func TestDemandImbalanceTriggersFleetReview(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{
			{ID: "st-busy", Name: "SUB", QueueSize: 28, HasObservation: true, ObservedAt: ago(2), ActiveCheckIns: 8},
			{ID: "st-calm", Name: "Sports", QueueSize: 3, HasObservation: true, ObservedAt: ago(4), AvailableVehicles: 3, AvgCapacity: 18},
		},
		Allocations: []domain.Recommendation{{
			FromStationID: "st-calm", FromStationName: "Sports",
			ToStationID: "st-busy", ToStationName: "SUB",
			SuggestedVehicle: "veh-1", SuggestedVehicleR: "ROVA-BUS-01",
			Reason:     "SUB has higher reported demand while Sports has spare capacity.",
			Confidence: "HIGH", ReceiverWaitMin: 25, DonorWaitMin: 4,
		}},
	}
	rec := find(Evaluate(in, DefaultThresholds()), TypeReviewVehicleAllocation)
	if rec == nil {
		t.Fatal("expected a REVIEW_VEHICLE_ALLOCATION recommendation")
	}
	if !rec.Evidence.ManagedFleetOnly {
		t.Error("allocation evidence must state that only the managed fleet is considered")
	}
	if rec.Evidence.SuggestedVehicle != "ROVA-BUS-01" {
		t.Errorf("suggested vehicle = %q", rec.Evidence.SuggestedVehicle)
	}
}

// 7. Independent provider vehicles are never suggested for managed-fleet
// reassignment, even when a provider reports many vehicles.
func TestIndependentProviderVehiclesNeverSuggested(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{
			{ID: "st-1", Name: "SUB", QueueSize: 30, HasObservation: true, ObservedAt: ago(2)},
			{ID: "st-2", Name: "Sports", QueueSize: 2, HasObservation: true, ObservedAt: ago(2)},
		},
		Services: []ServiceInput{{
			ID: "svc-1", Name: "Cabs to SUB", ProviderID: "p-1", ProviderName: "Cabs",
			OriginStationID: "st-1", DestinationStationID: "st-2",
			Availability: domain.AvailabilityAvailable, Freshness: domain.FreshnessRecent,
			VehiclesAvailable: 10, Capacity: intPtr(4), StatusUpdatedAt: ago(1),
		}},
		// No managed-fleet allocation: the provider's vehicles are not ROVA's.
	}
	if has(Evaluate(in, DefaultThresholds()), TypeReviewVehicleAllocation) {
		t.Fatal("provider vehicles must never produce a managed-fleet reassignment recommendation")
	}
}

// 8. Insufficient evidence yields low confidence, never a high-confidence
// operational recommendation.
func TestInsufficientEvidenceYieldsLowConfidence(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{{
			ID: "st-1", Name: "Angola", QueueSize: 12, HasObservation: true, ObservedAt: ago(2),
			// No check-ins, no boardings, no vehicles -> no service-rate evidence.
		}},
	}
	rec := find(Evaluate(in, DefaultThresholds()), TypeIncreaseCapacity)
	if rec == nil {
		t.Skip("engine chose to stay silent - also acceptable")
	}
	if rec.ConfidenceLevel == ConfidenceHigh || rec.Priority == PriorityCritical {
		t.Errorf("weak evidence produced confidence=%d priority=%s", rec.Confidence, rec.Priority)
	}
	if rec.Evidence.WaitAvailable {
		t.Error("wait should be unavailable without service-rate evidence")
	}
}

// 9. One evaluation returns at most one candidate per issue key.
func TestNoDuplicateCandidatesPerKey(t *testing.T) {
	in := Input{
		Now: testNow,
		Stations: []StationInput{{
			ID: "st-1", Name: "SUB", QueueSize: 30, HasObservation: true, ObservedAt: ago(2),
			ActiveCheckIns: 12, BoardingsLastHour: 5,
		}},
		Allocations: []domain.Recommendation{
			{FromStationID: "st-2", ToStationID: "st-1", ToStationName: "SUB", SuggestedVehicle: "v1", Confidence: "HIGH"},
			{FromStationID: "st-2", ToStationID: "st-1", ToStationName: "SUB", SuggestedVehicle: "v2", Confidence: "HIGH"},
		},
	}
	cands := Evaluate(in, DefaultThresholds())
	seen := map[string]bool{}
	for _, c := range cands {
		if seen[c.DedupeKey] {
			t.Fatalf("duplicate candidate for key %s", c.DedupeKey)
		}
		seen[c.DedupeKey] = true
	}
}

// 10. Lifecycle: dismissed/expired history is not recreated while evidence is
// no worse, but an escalation or a later incident is.
func TestShouldRecreateLifecycle(t *testing.T) {
	th := DefaultThresholds()
	high := Candidate{Priority: PriorityHigh, Confidence: 60}
	critical := Candidate{Priority: PriorityCritical, Confidence: 90}

	dismissed := &ExistingRecommendation{Status: StatusDismissed, Priority: PriorityHigh, UpdatedAt: testNow.Add(-time.Hour)}
	if ShouldRecreate(dismissed, high, testNow, th) {
		t.Error("dismissed recommendation with unchanged severity should not be recreated")
	}
	if !ShouldRecreate(dismissed, critical, testNow, th) {
		t.Error("an escalated incident should create a new recommendation")
	}

	old := &ExistingRecommendation{Status: StatusDismissed, Priority: PriorityHigh, UpdatedAt: testNow.Add(-7 * time.Hour)}
	if !ShouldRecreate(old, high, testNow, th) {
		t.Error("after the cooldown a new incident may be created")
	}

	expiredRecent := &ExistingRecommendation{Status: StatusExpired, Priority: PriorityMedium, UpdatedAt: testNow.Add(-10 * time.Minute)}
	if ShouldRecreate(expiredRecent, Candidate{Priority: PriorityMedium}, testNow, th) {
		t.Error("an expired recommendation should not immediately reappear")
	}
	expiredOld := &ExistingRecommendation{Status: StatusExpired, Priority: PriorityMedium, UpdatedAt: testNow.Add(-31 * time.Minute)}
	if !ShouldRecreate(expiredOld, Candidate{Priority: PriorityMedium}, testNow, th) {
		t.Error("after the expiry cooldown the issue may be regenerated")
	}

	if !ShouldRecreate(nil, high, testNow, th) {
		t.Error("no history should always allow creation")
	}
}

func intPtr(v int) *int { return &v }
