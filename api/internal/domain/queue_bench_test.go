package domain

import "testing"

func BenchmarkEstimateQueueDistance(b *testing.B) {
	for i := 0; i < b.N; i++ {
		_, _ = EstimateQueueDistance(40, 0.8)
	}
}

func BenchmarkCalibrateSpacing(b *testing.B) {
	for i := 0; i < b.N; i++ {
		_, _ = CalibrateSpacing(0.8, 60, CalibrationWindowMinutes, DefaultBaselineBoardingsPerHour)
	}
}

func BenchmarkScoreQueueConfidence(b *testing.B) {
	in := QueueConfidenceInput{
		HasObservation:  true,
		Verified:        true,
		Freshness:       "RECENT",
		ActiveCheckIns:  12,
		ObservedSize:    14,
		RecentBoardings: 30,
	}
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		_ = ScoreQueueConfidence(in)
	}
}

func BenchmarkEstimateWait(b *testing.B) {
	for i := 0; i < b.N; i++ {
		_ = EstimateWait(40, 3, 18, 0)
	}
}

func BenchmarkGenerateRecommendations(b *testing.B) {
	stations := []StationDemand{
		{StationID: "A", StationName: "High Demand", QueueSize: 60, AgeMinutes: 2, HasObservation: true},
		{StationID: "B", StationName: "Spare", QueueSize: 2, AgeMinutes: 2, HasObservation: true},
		{StationID: "C", StationName: "Mid", QueueSize: 20, AgeMinutes: 6, HasObservation: true},
	}
	vehicles := []AllocVehicle{
		{ID: "v1", RegistrationNumber: "BUS-1", Capacity: 18, StationID: "B", Status: VehicleAtHome},
		{ID: "v2", RegistrationNumber: "BUS-2", Capacity: 18, StationID: "B", Status: VehicleAtHome},
		{ID: "v3", RegistrationNumber: "BUS-3", Capacity: 18, StationID: "C", Status: VehicleAtHome},
	}
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		_ = GenerateRecommendations(stations, vehicles)
	}
}
