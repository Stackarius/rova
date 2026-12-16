package api

import (
	"context"
	"math"
	"time"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/domain"
	"rova/api/internal/queueest"
)

// queueEstimateParams returns the estimator parameters for this server.
func (s *Server) queueEstimateParams() queueest.Params {
	return queueest.DefaultParams()
}

// queuePoint is one past observation, newest first.
type queuePoint struct {
	At   time.Time
	Size int
}

// livePriorVariance is how little the line size is known before a human count:
// about 20 riders of standard deviation, since walk-ups are mostly untracked.
const livePriorVariance = 400

// queueSignals are the recent events the estimator learns from.
type queueSignals struct {
	BoardedTimes  []time.Time
	JoinsLastHour int
	Points        []queuePoint
}

// loadQueueSignals reads boardings, joins and the latest observations for a
// station in two small indexed queries. Errors degrade to empty signals: the
// live endpoint still answers from check-ins and the last observation.
func loadQueueSignals(ctx context.Context, tx pgx.Tx, stationID string) queueSignals {
	var signals queueSignals
	rows, err := tx.Query(ctx,
		`SELECT event_type, created_at FROM queue_position_events
		 WHERE station_id=$1 AND event_type IN ('BOARDED','JOINED')
		   AND created_at >= now() - interval '60 minutes'
		 ORDER BY created_at ASC`,
		stationID)
	if err == nil {
		for rows.Next() {
			var eventType string
			var at time.Time
			if rows.Scan(&eventType, &at) != nil {
				continue
			}
			if eventType == "BOARDED" {
				signals.BoardedTimes = append(signals.BoardedTimes, at)
			} else {
				signals.JoinsLastHour++
			}
		}
		rows.Close()
	}
	pointRows, err := tx.Query(ctx,
		`SELECT observed_at, queue_size FROM queue_observations
		 WHERE station_id=$1 ORDER BY observed_at DESC LIMIT 2`,
		stationID)
	if err == nil {
		for pointRows.Next() {
			var point queuePoint
			if pointRows.Scan(&point.At, &point.Size) == nil {
				signals.Points = append(signals.Points, point)
			}
		}
		pointRows.Close()
	}
	return signals
}

// queueEstimateInput collects everything one live estimate needs. It is a
// value type so the estimator stays pure and testable.
type queueEstimateInput struct {
	Now            time.Time
	Line           queueLine
	Signals        queueSignals
	AvailableBuses int
	AvgCapacity    int
	Params         queueest.Params
}

// queueEstimate is the estimator output used to build the live payload.
type queueEstimate struct {
	Size    int
	MinSize float64
	MaxSize float64
	Mean    float64
	Wait    domain.WaitEstimate
}

// estimateLiveQueue fuses the reported line, check-ins and recent events into a
// smoothed line size and a simulated boarding wait.
//
// The state is a scalar Kalman estimate: the latest human count is fused with
// the prior, tracked check-ins are a floor, boardings since the count are
// subtracted exactly and untracked arrivals are added at the observed join
// rate. The wait is a discrete bus simulation rather than size/rate, so the
// step function of bus capacity is respected.
func estimateLiveQueue(in queueEstimateInput) queueEstimate {
	p := in.Params
	now := in.Now

	start := now
	if in.Line.ObservedAt != nil && in.Line.ObservedAt.Before(now) {
		start = *in.Line.ObservedAt
	}
	// Every request rebuilds the state from scratch (nothing is persisted
	// between polls). The prior is centred on tracked check-ins, which are a
	// floor, and is deliberately wide before a human count: adoption is
	// partial, so the reported count is far more informative than the prior.
	priorVar := p.InitialVar
	if in.Line.ObservedAt != nil && livePriorVariance > priorVar {
		priorVar = livePriorVariance
	}
	state := queueest.State{Mean: float64(in.Line.ActiveCount), Var: priorVar, UpdatedAt: start}
	if in.Line.ObservedAt != nil {
		noise := p.ObsNoiseStudent
		if in.Line.Verified {
			noise = p.ObsNoiseVerified
		}
		state = queueest.Observe(state, float64(in.Line.Observed), noise, p)
	}
	state = queueest.ClampTracked(state, in.Line.ActiveCount)

	// Boardings after the count have already left the line, so remove them
	// exactly instead of waiting for the next observation.
	if in.Line.ObservedAt != nil {
		for _, at := range in.Signals.BoardedTimes {
			if at.After(*in.Line.ObservedAt) && !at.After(now) {
				state = queueest.Boarded(state, 1, p)
			}
		}
	}

	// The service rate is learned from boardings; the recent window is blended
	// in so a line that suddenly speeds up (or slows down) is followed sooner.
	serviceHour := queueest.ServiceFromBoardings(in.Signals.BoardedTimes, now, time.Hour, p)
	serviceRecent := queueest.ServiceFromBoardings(in.Signals.BoardedTimes, now, 20*time.Minute, p)
	mu := serviceHour.MuPerMin
	calibrated := serviceHour.Calibrated
	if serviceRecent.Calibrated {
		mu = 0.6*serviceRecent.MuPerMin + 0.4*serviceHour.MuPerMin
		calibrated = true
	}

	// Growth: app joins this hour plus the drift the last two counts reveal.
	lambda := 0.0
	if in.Signals.JoinsLastHour > 0 {
		lambda = float64(in.Signals.JoinsLastHour) / 60
	}
	gain := queueest.DriftGain{Alpha: p.DriftGainEWMA}
	if len(in.Signals.Points) >= 2 {
		latest, previous := in.Signals.Points[0], in.Signals.Points[1]
		if dt := latest.At.Sub(previous.At).Minutes(); dt >= 1 {
			gain.Update(dt, float64(latest.Size-previous.Size))
		}
	}
	drift := gain.RateNow()
	lambda += drift
	if lambda < 0 {
		lambda = 0
	}
	if lambda > 2 {
		lambda = 2
	}

	state = queueest.Predict(state, now, lambda, mu, p)
	state = queueest.ClampTracked(state, in.Line.ActiveCount)
	lo, hi := queueest.Interval(state, 1.28)

	// Stored sort keys are absolute and never renumbered, so the visible line
	// can't be shorter than the furthest claimed place.
	size := int(math.Round(state.Mean))
	if size < in.Line.ActiveCount {
		size = in.Line.ActiveCount
	}
	if size < in.Line.MaxSortKey {
		size = in.Line.MaxSortKey
	}

	capacity := in.AvgCapacity
	if capacity <= 0 {
		capacity = p.DefaultCapacity
	}
	avgLoad := (p.LoadMin + p.LoadMax) / 2
	if avgLoad <= 0 || avgLoad > 1 {
		avgLoad = 0.8
	}
	if in.AvailableBuses > 0 {
		capacityMu := float64(in.AvailableBuses) * float64(capacity) * avgLoad / 20
		if calibrated {
			mu = 0.65*mu + 0.35*capacityMu
		} else {
			mu = capacityMu
		}
	}

	confidence := "LOW"
	switch {
	case calibrated && in.AvailableBuses >= 2:
		confidence = "HIGH"
	case calibrated || in.AvailableBuses >= 2:
		confidence = "MEDIUM"
	}

	wait := domain.WaitEstimate{
		Confidence:    confidence,
		Basis:         "Simulated bus boarding of the estimated line",
		ThroughputPPH: math.Round(mu * 60),
	}
	if !calibrated && in.AvailableBuses == 0 && size > 0 {
		wait.Available = false
		wait.InsufficientTx = true
		wait.Basis = "No boarding rate or available buses to estimate throughput"
		return queueEstimate{Size: size, MinSize: lo, MaxSize: hi, Mean: state.Mean, Wait: wait}
	}

	headway := p.DefaultHeadwayMin
	if mu > 0 {
		headway = float64(capacity) * avgLoad / mu
	}
	result := queueest.SimulateWait(queueest.WaitInput{
		Ahead:    size,
		Capacity: capacity,
		Headway:  queueest.Exponential{Mean: headway},
		Load:     queueest.Uniform{Min: p.LoadMin, Max: p.LoadMax},
		Samples:  p.WaitSamples,
	}, nil)
	if !result.Available {
		wait.Available = false
		wait.InsufficientTx = true
		wait.Basis = "The line did not clear within the simulation horizon"
	} else {
		point := int(math.Round(result.P50))
		minM := int(math.Floor(result.P10))
		maxM := int(math.Ceil(result.P90))
		if minM > point {
			minM = point
		}
		if maxM < point {
			maxM = point
		}
		wait.Available = true
		wait.MinMinutes = minM
		wait.PointMinutes = point
		wait.MaxMinutes = maxM
		if size == 0 {
			wait.Confidence = "HIGH"
		}
	}

	return queueEstimate{Size: size, MinSize: lo, MaxSize: hi, Mean: state.Mean, Wait: wait}
}
