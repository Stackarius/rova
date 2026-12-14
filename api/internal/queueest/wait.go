package queueest

import (
	"math"
	"math/rand"
	"sort"
	"time"
)

// Dist samples a continuous distribution in the unit of the model using it
// (minutes for headway, fraction 0..1 for load).
type Dist interface {
	Sample(rng *rand.Rand) float64
}

// Uniform samples U(Min, Max).
type Uniform struct{ Min, Max float64 }

func (u Uniform) Sample(rng *rand.Rand) float64 {
	if u.Max <= u.Min {
		return u.Min
	}
	return u.Min + rng.Float64()*(u.Max-u.Min)
}

// Normal samples a normal distribution (mean, sd) truncated at zero.
type Normal struct{ Mean, SD float64 }

func (n Normal) Sample(rng *rand.Rand) float64 {
	if n.SD <= 0 {
		return math.Max(0, n.Mean)
	}
	return math.Max(0, rng.NormFloat64()*n.SD+n.Mean)
}

// Exponential samples an exponential distribution with the given mean.
type Exponential struct{ Mean float64 }

func (e Exponential) Sample(rng *rand.Rand) float64 {
	if e.Mean <= 0 {
		return 0
	}
	return rng.ExpFloat64() * e.Mean
}

// BusETA is an optional predicted bus arrival.
type BusETA struct {
	MinutesFromNow float64
	Capacity       int
}

// WaitInput configures one wait simulation.
type WaitInput struct {
	Ahead    int
	Buses    []BusETA // optional telemetry; when empty, headways are sampled
	Capacity int
	Headway  Dist // minutes between buses
	Load     Dist // fraction of capacity carried, 0..1
	Samples  int
}

// WaitResult is a percentile summary in minutes. Available is false when the
// model cannot produce a number.
type WaitResult struct {
	Available bool
	P10       float64
	P50       float64
	P90       float64
}

// SimulateWait runs a discrete bus simulation.
//
// Each sampled bus carries load = capacity * loadFraction. The rider boards the
// first bus whose cumulative carried riders reaches `ahead`. Bus arrival times
// come from the provided ETAs when present, otherwise from the headway
// distribution. This models the fact that a rider cannot board half a bus: the
// wait is a step function of bus arrivals, not ahead/mu.
func SimulateWait(in WaitInput, rng *rand.Rand) WaitResult {
	if in.Ahead <= 0 {
		return WaitResult{Available: true}
	}
	if rng == nil {
		rng = rand.New(rand.NewSource(1))
	}
	samples := in.Samples
	if samples <= 0 {
		samples = 1000
	}
	if in.Headway == nil {
		in.Headway = Exponential{Mean: 10}
	}
	if in.Load == nil {
		in.Load = Uniform{Min: 0.6, Max: 1}
	}
	if in.Capacity <= 0 {
		in.Capacity = 40
	}

	waits := make([]float64, 0, samples)
	for i := 0; i < samples; i++ {
		remaining := float64(in.Ahead)
		lastArrival := 0.0
		wait := -1.0
		for k := 0; k < 500; k++ {
			arrival := 0.0
			capacity := in.Capacity
			if k < len(in.Buses) {
				arrival = math.Max(lastArrival, in.Buses[k].MinutesFromNow)
				if in.Buses[k].Capacity > 0 {
					capacity = in.Buses[k].Capacity
				}
			} else {
				arrival = lastArrival + math.Max(0, in.Headway.Sample(rng))
			}
			lastArrival = arrival
			load := float64(capacity) * clamp01(in.Load.Sample(rng))
			remaining -= load
			if remaining <= 0 {
				wait = arrival
				break
			}
		}
		if wait < 0 {
			continue // never cleared within the horizon: drop the sample
		}
		waits = append(waits, wait)
	}
	if len(waits) == 0 {
		return WaitResult{}
	}
	sort.Float64s(waits)
	return WaitResult{
		Available: true,
		P10:       percentile(waits, 0.10),
		P50:       percentile(waits, 0.50),
		P90:       percentile(waits, 0.90),
	}
}

// ClearResult is the time for the line to empty (or a not-clearing marker).
type ClearResult struct {
	Minutes     float64
	NotClearing bool
}

// QueueClearTime estimates how long until the line empties.
//
// With arrivals lambda and service mu per minute, the line drains at mu-lambda.
// It only reports a number when mu > 1.1*lambda; otherwise the queue is
// effectively not clearing and a made-up number would be misleading.
func QueueClearTime(mean, lambda, mu float64) ClearResult {
	if mean <= 0 {
		return ClearResult{Minutes: 0}
	}
	if mu <= 0 || mu <= 1.1*lambda {
		return ClearResult{NotClearing: true}
	}
	return ClearResult{Minutes: mean / (mu - lambda)}
}

// ServiceModel summarizes boarding throughput learned from BOARDED events.
type ServiceModel struct {
	MuPerMin   float64
	HeadwayMin float64
	Capacity   int
	Samples    int
	Calibrated bool
}

// ServiceFromBoardings learns the service rate from recent boardings. With
// fewer than minSamples boardings it falls back to the capacity prior
// (capacity * average load / headway).
func ServiceFromBoardings(boarded []time.Time, now time.Time, window time.Duration, p Params) ServiceModel {
	capacity := p.DefaultCapacity
	if capacity <= 0 {
		capacity = 40
	}
	headway := p.DefaultHeadwayMin
	if headway <= 0 {
		headway = 10
	}
	avgLoad := (p.LoadMin + p.LoadMax) / 2
	if avgLoad <= 0 || avgLoad > 1 {
		avgLoad = 0.8
	}
	model := ServiceModel{
		MuPerMin:   float64(capacity) * avgLoad / headway,
		HeadwayMin: headway,
		Capacity:   capacity,
	}
	if window <= 0 {
		window = 60 * time.Minute
	}
	cutoff := now.Add(-window)
	count := 0
	for _, t := range boarded {
		if !t.Before(cutoff) && !t.After(now) {
			count++
		}
	}
	model.Samples = count
	if count >= 3 {
		model.MuPerMin = float64(count) / window.Minutes()
		model.Calibrated = true
	}
	return model
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func percentile(sorted []float64, q float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	if q <= 0 {
		return sorted[0]
	}
	if q >= 1 {
		return sorted[len(sorted)-1]
	}
	idx := int(math.Ceil(q*float64(len(sorted)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(sorted) {
		idx = len(sorted) - 1
	}
	return sorted[idx]
}
