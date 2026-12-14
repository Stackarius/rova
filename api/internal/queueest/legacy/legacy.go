// Package legacy is the pre-estimator queue logic, ported unchanged from
// api/internal/domain/queue.go and api/internal/api/queue_position_handlers.go.
// It exists only so the evaluation harness can compare the new estimator
// against the baseline. Do not improve it.
package legacy

import (
	"math"
	"time"
)

// Freshness thresholds (product spec defaults).
const (
	FreshRecentMinutes = 5
	FreshAgingMinutes  = 15
)

// Freshness classifies an observation age.
func Freshness(age time.Duration) string {
	mins := age.Minutes()
	switch {
	case mins <= float64(FreshRecentMinutes):
		return "RECENT"
	case mins <= float64(FreshAgingMinutes):
		return "AGING"
	default:
		return "STALE"
	}
}

// LineSize is the old estimator: max of the latest observation, the furthest
// active sort key and the active check-in count.
func LineSize(observed, maxSortKey, activeCount int) int {
	size := observed
	if maxSortKey > size {
		size = maxSortKey
	}
	if activeCount > size {
		size = activeCount
	}
	return size
}

// EstimateQueueDistance returns the old approximate distance range.
func EstimateQueueDistance(position int, spacingMetres float64) (float64, float64) {
	if position < 1 {
		return 0, 0
	}
	if spacingMetres <= 0 {
		spacingMetres = 0.8
	}
	point := float64(position-1) * spacingMetres
	return math.Round(point*0.75*10) / 10, math.Round(point*1.25*10) / 10
}

// Spacing calibration constants.
const (
	CalibrationWindowMinutes        = 60
	MinBoardingsForCalibration      = 3
	DefaultBaselineBoardingsPerHour = 40.0
	spacingSensitivity              = 0.3
	spacingMultiplierFloor          = 0.7
	spacingMultiplierCeiling        = 1.3
)

// CalibrateSpacing adjusts the assumed distance between riders using observed
// boarding throughput.
func CalibrateSpacing(baseMetres float64, boardings int, windowMinutes, baselinePerHour float64) (float64, bool) {
	if baseMetres <= 0 {
		baseMetres = 0.8
	}
	if baselinePerHour <= 0 {
		baselinePerHour = DefaultBaselineBoardingsPerHour
	}
	if windowMinutes <= 0 || boardings < MinBoardingsForCalibration {
		return baseMetres, false
	}
	observedPerHour := float64(boardings) / windowMinutes * 60
	multiplier := 1 - spacingSensitivity*(observedPerHour/baselinePerHour-1)
	if multiplier < spacingMultiplierFloor {
		multiplier = spacingMultiplierFloor
	}
	if multiplier > spacingMultiplierCeiling {
		multiplier = spacingMultiplierCeiling
	}
	return math.Round(baseMetres*multiplier*100) / 100, true
}

// QueueConfidence is the old confidence result.
type QueueConfidence struct {
	Score   int      `json:"score"`
	Level   string   `json:"level"`
	Reasons []string `json:"reasons"`
}

// QueueConfidenceInput collects the signals used to score an estimate.
type QueueConfidenceInput struct {
	HasObservation  bool
	Verified        bool
	Freshness       string
	ActiveCheckIns  int
	ObservedSize    int
	RecentBoardings int
}

// ScoreQueueConfidence is the old 0-100 point score.
func ScoreQueueConfidence(in QueueConfidenceInput) QueueConfidence {
	score := 0
	reasons := []string{}
	switch in.Freshness {
	case "RECENT":
		score += 45
		reasons = append(reasons, "fresh queue observation")
	case "AGING":
		score += 25
		reasons = append(reasons, "aging queue observation")
	case "STALE":
		score += 10
		reasons = append(reasons, "stale queue observation")
	default:
		reasons = append(reasons, "no queue observation")
	}
	if in.HasObservation {
		score += 10
		if in.Verified {
			score += 10
			reasons = append(reasons, "verified observation")
		}
	}
	switch {
	case in.ActiveCheckIns >= 8:
		score += 30
		reasons = append(reasons, "many live check-ins")
	case in.ActiveCheckIns >= 3:
		score += 20
		reasons = append(reasons, "several live check-ins")
	case in.ActiveCheckIns >= 1:
		score += 10
		reasons = append(reasons, "live check-ins")
	}
	if in.RecentBoardings >= MinBoardingsForCalibration {
		score += 10
		reasons = append(reasons, "boarding throughput calibration")
	}
	if in.HasObservation && in.ActiveCheckIns > 0 {
		largest := in.ObservedSize
		if in.ActiveCheckIns > largest {
			largest = in.ActiveCheckIns
		}
		tolerance := math.Max(3, float64(largest)*0.25)
		if diff := math.Abs(float64(in.ObservedSize - in.ActiveCheckIns)); diff <= tolerance {
			score += 10
			reasons = append(reasons, "reported and checked-in sizes agree")
		} else {
			score -= 10
			reasons = append(reasons, "reported and checked-in sizes differ")
		}
	}
	if score < 0 {
		score = 0
	}
	if score > 100 {
		score = 100
	}
	level := "LOW"
	switch {
	case score >= 70:
		level = "HIGH"
	case score >= 40:
		level = "MEDIUM"
	}
	return QueueConfidence{Score: score, Level: level, Reasons: reasons}
}

// QueueActivity compares the latest and previous queue observations.
func QueueActivity(previousSizes []int) string {
	if len(previousSizes) < 2 {
		return "STABLE"
	}
	difference := previousSizes[0] - previousSizes[1]
	if difference >= 3 {
		return "GROWING"
	}
	if difference <= -3 {
		return "SHRINKING"
	}
	return "STABLE"
}

// WaitEstimate is the old wait result.
type WaitEstimate struct {
	Available      bool    `json:"available"`
	MinMinutes     int     `json:"minMinutes"`
	MaxMinutes     int     `json:"maxMinutes"`
	PointMinutes   int     `json:"pointMinutes"`
	ThroughputPPH  float64 `json:"throughputPerHour"`
	Basis          string  `json:"basis"`
	Confidence     string  `json:"confidence"`
	InsufficientTx bool    `json:"insufficientData"`
}

// EstimateWait is the old wait model: QueueSize / EffectiveServiceRate with a
// Poisson 80% interval.
func EstimateWait(queueSize int, availableBuses int, avgCapacity int, observedBoardingsPerHour int) WaitEstimate {
	if queueSize <= 0 {
		return WaitEstimate{
			Available:     true,
			PointMinutes:  0,
			Basis:         "No reported queue",
			Confidence:    "HIGH",
			ThroughputPPH: 0,
		}
	}

	const loadFactor = 0.85
	const minutesPerBus = 20.0
	capacityRate := 0.0
	if availableBuses > 0 && avgCapacity > 0 {
		capacityRate = float64(availableBuses) * float64(avgCapacity) * loadFactor / minutesPerBus
	}
	observedRate := float64(observedBoardingsPerHour) / 60
	hasObserved := observedBoardingsPerHour >= MinBoardingsForCalibration && observedRate > 0

	rate := capacityRate
	basis := "Queue size divided by estimated boarding throughput"
	switch {
	case hasObserved && capacityRate > 0:
		rate = 0.65*observedRate + 0.35*capacityRate
		basis = "Queue size divided by observed boarding throughput"
	case hasObserved:
		rate = observedRate
		basis = "Queue size divided by observed boarding throughput"
	}
	if rate <= 0 {
		return WaitEstimate{
			Available:      false,
			InsufficientTx: true,
			Basis:          "No available buses to estimate throughput",
			Confidence:     "LOW",
		}
	}

	point := float64(queueSize) / rate
	spread := math.Max(2, 1.28*math.Sqrt(float64(queueSize))/rate)
	minM := int(math.Max(0, math.Round(point-spread)))
	maxM := int(math.Round(point + spread))

	confidence := "LOW"
	switch {
	case hasObserved && availableBuses >= 2:
		confidence = "HIGH"
	case hasObserved || availableBuses >= 2:
		confidence = "MEDIUM"
	}

	return WaitEstimate{
		Available:     true,
		MinMinutes:    minM,
		MaxMinutes:    maxM,
		PointMinutes:  int(math.Round(point)),
		ThroughputPPH: math.Round(rate * 60),
		Basis:         basis,
		Confidence:    confidence,
	}
}
