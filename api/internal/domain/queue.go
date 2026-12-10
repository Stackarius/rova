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

// EstimateWait produces a simple, transparent waiting-time range.
//
// Model: WaitingTime = QueueSize / EffectiveThroughputPerMinute.
// Effective throughput is derived from available buses at a station,
// their capacity, and an assumed average boarding load factor.
func EstimateWait(queueSize int, availableBuses int, avgCapacity int) WaitEstimate {
	if queueSize <= 0 {
		return WaitEstimate{
			Available:     true,
			PointMinutes:  0,
			Basis:         "No reported queue",
			Confidence:    "HIGH",
			ThroughputPPH: 0,
		}
	}
	if availableBuses <= 0 || avgCapacity <= 0 {
		return WaitEstimate{
			Available:      false,
			InsufficientTx: true,
			Basis:          "No available buses to estimate throughput",
			Confidence:     "LOW",
		}
	}

	const loadFactor = 0.85
	perBus := float64(avgCapacity) * loadFactor
	// Assume roughly one full load per bus per 20 minutes while demand persists.
	minutesPerBus := 20.0
	throughputPerMin := (float64(availableBuses) * perBus) / minutesPerBus
	if throughputPerMin <= 0 {
		return WaitEstimate{Available: false, InsufficientTx: true, Confidence: "LOW"}
	}

	point := float64(queueSize) / throughputPerMin
	// Range widens as the estimate grows to reflect uncertainty.
	spread := math.Max(2.0, point*0.35)
	minM := int(math.Max(0, math.Round(point-spread)))
	maxM := int(math.Round(point + spread))

	confidence := "MEDIUM"
	if availableBuses >= 2 {
		confidence = "HIGH"
	}

	return WaitEstimate{
		Available:     true,
		MinMinutes:    minM,
		MaxMinutes:    maxM,
		PointMinutes:  int(math.Round(point)),
		ThroughputPPH: math.Round(throughputPerMin * 60),
		Basis:         "Queue size divided by estimated boarding throughput",
		Confidence:    confidence,
	}
}
