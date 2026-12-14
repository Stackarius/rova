package coordination

import (
	"time"

	"rova/api/internal/domain"
)

// Confidence bands follow the queue confidence convention (HIGH >= 70,
// MEDIUM >= 40, otherwise LOW).
func ConfidenceLevelFor(score int) ConfidenceLevel {
	switch {
	case score >= 70:
		return ConfidenceHigh
	case score >= 40:
		return ConfidenceMedium
	default:
		return ConfidenceLow
	}
}

func clampScore(v int) int {
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return v
}

// stationConfidence reuses the existing queue confidence model so the engine
// has no second notion of queue trustworthiness.
func stationConfidence(now time.Time, st StationInput) domain.QueueConfidence {
	if !st.HasObservation || st.ObservedAt == nil {
		return domain.QueueConfidence{
			Score:   0,
			Level:   "LOW",
			Reasons: []string{"no queue observation"},
		}
	}
	age := now.Sub(*st.ObservedAt)
	return domain.ScoreQueueConfidence(domain.QueueConfidenceInput{
		HasObservation:  true,
		Verified:        st.ObservationVerified,
		Freshness:       domain.Freshness(age),
		ActiveCheckIns:  st.ActiveCheckIns,
		ObservedSize:    st.QueueSize,
		RecentBoardings: st.BoardingsLastHour,
	})
}

func observationAgeMinutes(now time.Time, at *time.Time) int {
	if at == nil {
		return 0
	}
	mins := int(now.Sub(*at).Minutes())
	if mins < 0 {
		return 0
	}
	return mins
}

func observationFreshness(now time.Time, at *time.Time) string {
	if at == nil {
		return domain.FreshnessNoData
	}
	return domain.Freshness(now.Sub(*at))
}

func trendWord(trend string) string {
	switch trend {
	case "GROWING":
		return "queue growing"
	case "SHRINKING":
		return "queue shrinking"
	default:
		return "queue steady"
	}
}

// StationAssessment bundles the station signals shared by the engine and the
// station pressure endpoint.
type StationAssessment struct {
	QueueSize  int
	Trend      string
	Freshness  string
	AgeMinutes int
	Wait       domain.WaitEstimate
	Confidence domain.QueueConfidence
}

// AssessStation derives the station's estimated size, trend, wait and
// confidence from one snapshot. Missing observations stay explicitly missing.
func AssessStation(now time.Time, st StationInput) StationAssessment {
	size := st.EstimatedSize()
	return StationAssessment{
		QueueSize:  size,
		Trend:      st.Trend(),
		Freshness:  observationFreshness(now, st.ObservedAt),
		AgeMinutes: observationAgeMinutes(now, st.ObservedAt),
		Wait:       domain.EstimateWait(size, st.AvailableVehicles, st.AvgCapacity, st.BoardingsLastHour),
		Confidence: stationConfidence(now, st),
	}
}

// PressureBand is the student/coordinator-facing severity of a station right
// now. It never returns CRITICAL without fresh evidence and a real wait.
func PressureBand(size, waitMin int, trend string, confidence int, th Thresholds) string {
	switch {
	case size >= th.CapacityCriticalQueue && waitMin >= th.CapacityCriticalWait &&
		confidence >= 50 && trend != "SHRINKING":
		return "CRITICAL"
	case size >= th.CapacityQueueHigh || waitMin >= 20:
		return "HIGH"
	case size >= th.CapacityQueueMin || waitMin >= th.CapacityWaitMin:
		return "MODERATE"
	default:
		return "LOW"
	}
}
