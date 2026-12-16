package domain

import (
	"math"
	"time"
)

// Queue freshness thresholds (configurable defaults from the product spec).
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

// IsStale reports whether an observation is older than the aging threshold.
func IsStale(age time.Duration) bool {
	return age > time.Duration(FreshAgingMinutes)*time.Minute
}

// EstimateQueueDistance returns a deliberately approximate range. It is based
// only on estimated queue position and configurable person spacing. The default
// spacing of 0.8 m is roughly one footstep between riders; the range widens
// because a line bunches up when it moves and spreads out when it stalls.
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

// Spacing calibration constants. The baseline is the expected boarding rate
// for a normal queue; observed throughput near it leaves spacing unchanged.
const (
	CalibrationWindowMinutes        = 60
	MinBoardingsForCalibration      = 3
	DefaultBaselineBoardingsPerHour = 40.0
	spacingSensitivity              = 0.3
	spacingMultiplierFloor          = 0.7
	spacingMultiplierCeiling        = 1.3
	// calibrationTrustBoardings is the count at which a calibration adjustment
	// is fully trusted. Below it the adjustment is shrunk toward the base
	// spacing, because a handful of boardings cannot distinguish a fast line
	// from a lucky minute.
	calibrationTrustBoardings = 12.0
)

// CalibrateSpacing adjusts the assumed distance between riders using observed
// boarding throughput. Riders stand about a footstep apart, but a fast-moving
// line closes ranks while a slow one spreads out, so the spacing follows the
// observed speed. It returns the base spacing unchanged when there is not
// enough recent data.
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
	trust := math.Min(1, float64(boardings)/calibrationTrustBoardings)
	multiplier := 1 - spacingSensitivity*(observedPerHour/baselinePerHour-1)*trust
	if multiplier < spacingMultiplierFloor {
		multiplier = spacingMultiplierFloor
	}
	if multiplier > spacingMultiplierCeiling {
		multiplier = spacingMultiplierCeiling
	}
	return math.Round(baseMetres*multiplier*100) / 100, true
}

// QueueConfidence explains how much a live queue estimate can be trusted.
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

// ScoreQueueConfidence turns freshness, participation and calibration signals
// into a 0-100 score with an explainable HIGH/MEDIUM/LOW level.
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

func minutesToDuration(m int) time.Duration {
	return time.Duration(m) * time.Minute
}

// WaitEstimate describes an explainable waiting-time estimate.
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

// EstimateWait produces a transparent waiting-time range.
//
// Model: WaitingTime = QueueSize / EffectiveServiceRate.
// The service rate is riders boarded per minute. When recent boardings were
// observed they are blended with the capacity-based prior; otherwise the prior
// alone is used. The range is an approximate 80% interval from the Poisson
// variance of serving queueSize riders.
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
	// Serving N riders at rate r has standard deviation sqrt(N)/r; the spread
	// is that 80% half-width with a 2 minute floor.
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
