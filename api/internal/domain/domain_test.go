package domain

import "testing"

func TestTicketLifecycle(t *testing.T) {
	// ACTIVE -> boarding -> IN_USE -> dropoff -> REDEEMED
	next, err := NextTicketStatus(TicketActive, ValidationBoarding)
	if err != nil || next != TicketInUse {
		t.Fatalf("expected ACTIVE->IN_USE, got %s err=%v", next, err)
	}
	next, err = NextTicketStatus(next, ValidationDropoff)
	if err != nil || next != TicketRedeemed {
		t.Fatalf("expected IN_USE->REDEEMED, got %s err=%v", next, err)
	}
	// A second boarding must fail.
	if _, err := NextTicketStatus(TicketInUse, ValidationBoarding); err == nil {
		t.Fatal("expected second boarding to fail")
	}
	// Redeeming twice must fail.
	if _, err := NextTicketStatus(TicketRedeemed, ValidationDropoff); err == nil {
		t.Fatal("expected second drop-off to fail")
	}
	// Drop-off before boarding must fail.
	if _, err := NextTicketStatus(TicketActive, ValidationDropoff); err == nil {
		t.Fatal("expected drop-off before boarding to fail")
	}
}

func TestDeploymentLifecycle(t *testing.T) {
	steps := []struct {
		from   DeploymentStatus
		action DeploymentAction
		want   DeploymentStatus
	}{
		{DeploymentProposed, ActionApprove, DeploymentApproved},
		{DeploymentApproved, ActionDispatch, DeploymentDispatched},
		{DeploymentDispatched, ActionServe, DeploymentServing},
		{DeploymentServing, ActionReturn, DeploymentReturning},
		{DeploymentReturning, ActionComplete, DeploymentCompleted},
	}
	for _, s := range steps {
		got, err := NextDeploymentStatus(s.from, s.action)
		if err != nil || got != s.want {
			t.Fatalf("%s + %s: want %s, got %s err=%v", s.from, s.action, s.want, got, err)
		}
	}
	// Cannot dispatch an unapproved deployment.
	if _, err := NextDeploymentStatus(DeploymentProposed, ActionDispatch); err == nil {
		t.Fatal("expected dispatch-before-approval to fail")
	}
	// Cannot complete a deployment that is not returning.
	if _, err := NextDeploymentStatus(DeploymentServing, ActionComplete); err == nil {
		t.Fatal("expected complete-before-returning to fail")
	}
	// Reject only from PROPOSED.
	if _, err := NextDeploymentStatus(DeploymentApproved, ActionReject); err == nil {
		t.Fatal("expected reject-of-approved to fail")
	}
}

func TestFreshness(t *testing.T) {
	if Freshness(0) != "RECENT" {
		t.Fatal("0 min should be RECENT")
	}
	if Freshness(10*60*1e9) != "AGING" {
		t.Fatal("10 min should be AGING")
	}
	if Freshness(30*60*1e9) != "STALE" {
		t.Fatal("30 min should be STALE")
	}
}

func TestEstimateWait(t *testing.T) {
	// No buses -> insufficient.
	est := EstimateWait(20, 0, 18, 0)
	if est.Available || !est.InsufficientTx {
		t.Fatal("expected insufficient data with no buses")
	}
	// With buses -> a positive range.
	est = EstimateWait(20, 1, 18, 0)
	if !est.Available {
		t.Fatal("expected an estimate")
	}
	if est.MinMinutes > est.PointMinutes || est.PointMinutes > est.MaxMinutes {
		t.Fatalf("wait range not ordered: %+v", est)
	}
	// Empty queue -> zero wait.
	est = EstimateWait(0, 1, 18, 0)
	if !est.Available || est.PointMinutes != 0 {
		t.Fatal("empty queue should be zero wait")
	}
}

func TestEstimateQueueDistance(t *testing.T) {
	minM, maxM := EstimateQueueDistance(5, 0.8)
	if minM < 2.3 || minM > 2.5 || maxM < 3.9 || maxM > 4.1 {
		t.Fatalf("unexpected estimated range: %.1f–%.1fm", minM, maxM)
	}
}

func TestCalibrateSpacing(t *testing.T) {
	// Not enough boardings -> base spacing, not calibrated.
	spacing, calibrated := CalibrateSpacing(0.8, 2, 60, 40)
	if calibrated || spacing != 0.8 {
		t.Fatalf("expected uncalibrated base spacing, got %.2f calibrated=%v", spacing, calibrated)
	}
	// At the baseline rate spacing is unchanged but marked calibrated.
	spacing, calibrated = CalibrateSpacing(0.8, 40, 60, 40)
	if !calibrated || spacing != 0.8 {
		t.Fatalf("expected calibrated baseline spacing, got %.2f calibrated=%v", spacing, calibrated)
	}
	// Busier boarding -> denser queue.
	fast, _ := CalibrateSpacing(0.8, 80, 60, 40)
	if fast >= 0.8 {
		t.Fatalf("expected tighter spacing for fast boarding, got %.2f", fast)
	}
	// Slower boarding -> more spread out, within the cap.
	slow, _ := CalibrateSpacing(0.8, 4, 60, 40)
	if slow <= 0.8 || slow > 0.8*1.3 {
		t.Fatalf("expected wider capped spacing for slow boarding, got %.2f", slow)
	}
	// Four boardings are weak evidence: the adjustment is shrunk toward the
	// base spacing instead of swinging the full amount.
	if slow > 0.95 {
		t.Fatalf("expected a shrunk adjustment for few boardings, got %.2f", slow)
	}
	// With plenty of boardings the same rate moves spacing further.
	many, _ := CalibrateSpacing(0.8, 40, 60, 400)
	if many <= slow {
		t.Fatalf("more evidence should adjust further: many=%.2f slow=%.2f", many, slow)
	}
}

func TestScoreQueueConfidence(t *testing.T) {
	// A fresh, verified observation that matches live check-ins scores HIGH.
	conf := ScoreQueueConfidence(QueueConfidenceInput{
		HasObservation: true, Verified: true, Freshness: "RECENT",
		ActiveCheckIns: 5, ObservedSize: 6, RecentBoardings: 10,
	})
	if conf.Level != "HIGH" || conf.Score < 70 {
		t.Fatalf("expected HIGH confidence, got %s (%d)", conf.Level, conf.Score)
	}
	// No observation and no participation is LOW.
	conf = ScoreQueueConfidence(QueueConfidenceInput{Freshness: "NO_DATA"})
	if conf.Level != "LOW" || conf.Score != 0 {
		t.Fatalf("expected LOW confidence, got %s (%d)", conf.Level, conf.Score)
	}
	// A stale observation with disagreeing sizes scores lower than one that agrees.
	stale := ScoreQueueConfidence(QueueConfidenceInput{
		HasObservation: true, Freshness: "STALE",
		ActiveCheckIns: 14, ObservedSize: 2,
	})
	agree := ScoreQueueConfidence(QueueConfidenceInput{
		HasObservation: true, Freshness: "STALE",
		ActiveCheckIns: 14, ObservedSize: 14,
	})
	if stale.Score >= agree.Score || stale.Level == "HIGH" {
		t.Fatalf("expected disagreement to lower confidence: stale=%d agree=%d", stale.Score, agree.Score)
	}
	// An aging observation with moderate participation lands in the middle.
	conf = ScoreQueueConfidence(QueueConfidenceInput{
		HasObservation: true, Freshness: "AGING",
		ActiveCheckIns: 4, ObservedSize: 5,
	})
	if conf.Level != "MEDIUM" {
		t.Fatalf("expected MEDIUM confidence, got %s (%d)", conf.Level, conf.Score)
	}
}

func TestQueueActivity(t *testing.T) {
	if QueueActivity([]int{40, 30}) != "GROWING" {
		t.Fatal("expected growing queue")
	}
	if QueueActivity([]int{10, 20}) != "SHRINKING" {
		t.Fatal("expected shrinking queue")
	}
	if QueueActivity([]int{12, 11}) != "STABLE" {
		t.Fatal("expected stable queue")
	}
}

func TestAllocationPreservesCoverage(t *testing.T) {
	stations := []StationDemand{
		{StationID: "A", StationName: "High Demand", QueueSize: 60, AgeMinutes: 2, HasObservation: true},
		{StationID: "B", StationName: "Spare", QueueSize: 2, AgeMinutes: 2, HasObservation: true},
	}
	// B has only one available bus: giving it away would empty the station.
	vehicles := []AllocVehicle{
		{ID: "v1", RegistrationNumber: "BUS-1", Capacity: 18, StationID: "B", Status: VehicleAtHome},
	}
	recs := GenerateRecommendations(stations, vehicles)
	if len(recs) != 0 {
		t.Fatalf("expected no recommendation when donor would be emptied, got %d", len(recs))
	}

	// Now B has two available buses -> a transfer is reasonable.
	vehicles = append(vehicles,
		AllocVehicle{ID: "v2", RegistrationNumber: "BUS-2", Capacity: 18, StationID: "B", Status: VehicleAtHome})
	recs = GenerateRecommendations(stations, vehicles)
	if len(recs) != 1 {
		t.Fatalf("expected one recommendation, got %d", len(recs))
	}
	if recs[0].FromStationID != "B" || recs[0].ToStationID != "A" {
		t.Fatalf("unexpected recommendation direction: %+v", recs[0])
	}
}

func TestAllocationStaleLowersConfidence(t *testing.T) {
	stations := []StationDemand{
		{StationID: "A", StationName: "High", QueueSize: 80, AgeMinutes: 40, HasObservation: true},
		{StationID: "B", StationName: "Spare", QueueSize: 1, AgeMinutes: 1, HasObservation: true},
	}
	vehicles := []AllocVehicle{
		{ID: "v1", RegistrationNumber: "BUS-1", Capacity: 18, StationID: "B", Status: VehicleAtHome},
		{ID: "v2", RegistrationNumber: "BUS-2", Capacity: 18, StationID: "B", Status: VehicleAtHome},
	}
	recs := GenerateRecommendations(stations, vehicles)
	if len(recs) != 1 {
		t.Fatalf("expected one recommendation, got %d", len(recs))
	}
	if recs[0].Confidence != "LOW" {
		t.Fatalf("expected LOW confidence for stale data, got %s", recs[0].Confidence)
	}
	if len(recs[0].Warnings) == 0 {
		t.Fatal("expected a stale-data warning")
	}
}
