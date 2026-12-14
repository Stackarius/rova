// Package queueest is a pure, deterministic estimator for station queue size.
//
// It carries a scalar Kalman state (Mean, Var) over the number of riders in
// line. Time is always passed in by the caller - the package reads no clock,
// touches no database and keeps no globals - so every function is deterministic
// and unit-testable.
//
// Event handling model:
//   - Predict adds expected UNTRACKED arrivals between events (lambda) and
//     process noise. It never subtracts service: boardings are applied exactly
//     by Boarded.
//   - Arrived/Boarded/Left apply tracked evidence exactly to the mean.
//   - Observe fuses a noisy absolute count (a human report) with the state.
package queueest

import (
	"math"
	"time"
)

// State is a scalar Kalman estimate of riders currently in line at a station.
type State struct {
	Mean      float64
	Var       float64
	UpdatedAt time.Time
}

// NewState returns an uninformative prior for a station.
func NewState(now time.Time, p Params) State {
	return State{Mean: 0, Var: p.InitialVar, UpdatedAt: now}
}

// Predict advances the state to now.
//
// dt is minutes since UpdatedAt. Expected untracked arrivals add
// lambda*dt to the mean; variance grows with the combined arrival and service
// intensity (lambda+mu)*dt, scaled by Params.ProcessNoiseScale.
//
// mu is accepted so the caller can pass the same service rate it uses for
// wait estimates, but it is NOT subtracted from the mean: boardings are
// applied exactly through Boarded, so subtracting them here would double count.
func Predict(s State, now time.Time, lambdaPerMin, muPerMin float64, p Params) State {
	dt := now.Sub(s.UpdatedAt).Minutes()
	if dt <= 0 {
		return s
	}
	if lambdaPerMin < 0 {
		lambdaPerMin = 0
	}
	if muPerMin < 0 {
		muPerMin = 0
	}
	s.Mean += lambdaPerMin * dt
	s.Var += (lambdaPerMin + muPerMin) * dt * p.ProcessNoiseScale
	s.UpdatedAt = now
	return s
}

// Arrived applies tracked arrivals exactly (one or more check-ins joined).
func Arrived(s State, n int) State {
	if n > 0 {
		s.Mean += float64(n)
	}
	return s
}

// Boarded applies n confirmed boardings. The small variance bump reflects
// uncertainty about rider attribution (e.g. a boarding may belong to someone
// who was never tracked).
func Boarded(s State, n int, p Params) State {
	if n <= 0 {
		return s
	}
	s.Mean = math.Max(0, s.Mean-float64(n))
	s.Var += p.BoardedVarPerRider * float64(n)
	return s
}

// Left applies n riders leaving without boarding (abandonment, expiry,
// correction out of line). No variance bump: leaving removes a rider we were
// already tracking.
func Left(s State, n int) State {
	if n <= 0 {
		return s
	}
	s.Mean = math.Max(0, s.Mean-float64(n))
	return s
}

// Observe fuses an absolute observation z with noise variance r (r is the
// squared standard error in riders). Huge r barely moves the mean; tiny r snaps
// to z.
func Observe(s State, z, r float64, p Params) State {
	if r <= 0 {
		r = 1e-9
	}
	if z < 0 {
		z = 0
	}
	k := s.Var / (s.Var + r)
	s.Mean += k * (z - s.Mean)
	s.Var *= 1 - k
	if s.Var < p.VarFloor {
		s.Var = p.VarFloor
	}
	if s.Mean < 0 {
		s.Mean = 0
	}
	return s
}

// ClampTracked raises the mean to at least the number of riders we can
// physically see checked in. The state can never claim fewer people than are
// tracked.
func ClampTracked(s State, activeTracked int) State {
	if activeTracked < 0 {
		activeTracked = 0
	}
	if s.Mean < float64(activeTracked) {
		s.Mean = float64(activeTracked)
	}
	return s
}

// Interval returns the mean +/- z standard deviations, floored at zero.
// z=1.28 gives an approximate 80% interval.
func Interval(s State, z float64) (lo, hi float64) {
	if z < 0 {
		z = 0
	}
	sd := math.Sqrt(math.Max(0, s.Var))
	lo = math.Max(0, s.Mean-z*sd)
	hi = s.Mean + z*sd
	return lo, hi
}
