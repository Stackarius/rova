package main

import (
	"math"
	"math/rand"
	"sort"
	"time"

	"rova/api/internal/queueest"
	"rova/api/internal/queueest/legacy"
)

// truthPoint is one ground-truth line size.
type truthPoint struct {
	at time.Time
	n  int
}

// dataset is one scenario: an ordered event stream plus optional truth.
type dataset struct {
	name   string
	events []queueest.Event
	truth  []truthPoint
	start  time.Time
	end    time.Time
}

// truthAt returns the truth at t when a truth point is within 2 minutes.
func (d *dataset) truthAt(t time.Time) (int, bool) {
	if len(d.truth) == 0 {
		return 0, false
	}
	i := sort.Search(len(d.truth), func(i int) bool { return d.truth[i].at.After(t) })
	if i == 0 {
		return 0, false
	}
	p := d.truth[i-1]
	if t.Sub(p.at) > 2*time.Minute {
		return 0, false
	}
	return p.n, true
}

// ride tracks one student's check-in from join to board for the wait/position
// metrics.
type ride struct {
	joinedAt       time.Time
	claimed        int
	aheadAtJoin    int
	boardedAtCount int
	legacyP50      float64
	legacyLo       float64
	legacyHi       float64
	newP10         float64
	newP50         float64
	newP90         float64
	boarded        bool
}

// aheadTrack is the mutable derivation state for one rider.
type aheadTrack struct {
	ahead     int
	claimed   int
	boardings int
	gone      int
}

// sizeSample is one evaluation instant.
type sizeSample struct {
	at        time.Time
	truth     int
	hasTruth  bool
	legacy    float64
	mean      float64
	lo        float64
	hi        float64
	ageBucket string
}

// replay drives both estimators over one dataset.
type replay struct {
	p       queueest.Params
	station string
	lite    bool // skip the wait simulation (used by the parameter sweep)

	profile      *queueest.LambdaProfile
	gain         queueest.DriftGain
	state        queueest.State
	boardedTimes []time.Time
	active       map[string]int
	lastObsAt    time.Time
	hasObs       bool

	// legacy trackers
	lActive   map[string]int
	lMaxKey   int
	lObserved int
	lHasObs   bool

	rides        map[string]*ride
	ahead        map[string]*aheadTrack
	boardedCount int
	joinSeq      int

	sizeSamples []sizeSample
	waitLegacy  []float64
	waitNew     []float64
	waitActual  []float64
	waitCovL    []bool
	waitCovN    []bool
	posLegacy   []float64
	posNew      []float64
	posActual   []float64
}

func newReplay(p queueest.Params, station string, events []queueest.Event, lite bool) *replay {
	start := time.Time{}
	if len(events) > 0 {
		start = events[0].At
	}
	return &replay{
		p:       p,
		station: station,
		lite:    lite,
		profile: queueest.NewLambdaProfileFromParams(p),
		gain:    queueest.DriftGain{Alpha: p.DriftGainEWMA},
		state:   queueest.NewState(start, p),
		active:  map[string]int{},
		lActive: map[string]int{},
		rides:   map[string]*ride{},
		ahead:   map[string]*aheadTrack{},
	}
}

// lambdaAt combines the learned arrival profile with the drift correction.
func (r *replay) lambdaAt(t time.Time) float64 {
	return r.profile.Rate(r.station, t) + r.gain.RateNow()
}

func (r *replay) serviceMu(t time.Time) float64 {
	return queueest.ServiceFromBoardings(r.boardedTimes, t, time.Hour, r.p).MuPerMin
}

func (r *replay) trackedAhead(position int) int {
	n := 0
	for _, key := range r.active {
		if key < position {
			n++
		}
	}
	return n
}

func (r *replay) legacySize() float64 {
	return float64(legacy.LineSize(r.lObserved, r.lMaxKey, len(r.lActive)))
}

func (r *replay) legacyRecomputeMax() {
	maxKey := 0
	for _, key := range r.lActive {
		if key > maxKey {
			maxKey = key
		}
	}
	r.lMaxKey = maxKey
}

// process applies one event to both estimators.
func (r *replay) process(e queueest.Event) {
	if r.station != "" && e.StationID != "" && e.StationID != r.station {
		return
	}
	lambda := r.lambdaAt(e.At)
	r.state = queueest.Predict(r.state, e.At, lambda, r.serviceMu(e.At), r.p)

	switch e.Type {
	case queueest.EventJoined:
		r.joinSeq++
		ahead := queueest.AheadAtJoin(e.Position, r.trackedAhead(e.Position), r.state.Mean)
		mu := r.serviceMu(e.At)
		legacySize := r.legacySize()
		if !r.lite {
			lw := legacy.EstimateWait(int(legacySize), 0, 0, int(math.Round(mu*60)))
			nr := queueest.SimulateWait(queueest.WaitInput{
				Ahead:    ahead,
				Capacity: r.p.DefaultCapacity,
				Headway:  queueest.Exponential{Mean: r.p.DefaultHeadwayMin},
				Load:     queueest.Uniform{Min: r.p.LoadMin, Max: r.p.LoadMax},
				Samples:  r.p.WaitSamples,
			}, rand.New(rand.NewSource(int64(r.joinSeq)*7919+17)))
			r.rides[e.CheckInID] = &ride{
				joinedAt:       e.At,
				claimed:        e.Position,
				aheadAtJoin:    ahead,
				boardedAtCount: r.boardedCount,
				legacyP50:      float64(lw.PointMinutes),
				legacyLo:       float64(lw.MinMinutes),
				legacyHi:       float64(lw.MaxMinutes),
				newP10:         nr.P10,
				newP50:         nr.P50,
				newP90:         nr.P90,
			}
		}
		r.ahead[e.CheckInID] = &aheadTrack{ahead: ahead, claimed: e.Position}
		r.active[e.CheckInID] = e.Position
		r.state = queueest.ClampTracked(r.state, len(r.active))
		r.profile.ObserveJoin(e.StationID, e.At)

		r.lActive[e.CheckInID] = e.Position
		if e.Position > r.lMaxKey {
			r.lMaxKey = e.Position
		}

	case queueest.EventBoarded, queueest.EventLeft, queueest.EventExpired:
		sortKey, hadKey := r.active[e.CheckInID]
		if e.Type == queueest.EventBoarded {
			if rd, ok := r.rides[e.CheckInID]; ok && !rd.boarded {
				rd.boarded = true
				r.waitLegacy = append(r.waitLegacy, rd.legacyP50)
				r.waitNew = append(r.waitNew, rd.newP50)
				actual := e.At.Sub(rd.joinedAt).Minutes()
				r.waitActual = append(r.waitActual, math.Max(0, actual))
				r.waitCovL = append(r.waitCovL, actual >= rd.legacyLo && actual <= rd.legacyHi)
				r.waitCovN = append(r.waitCovN, actual >= rd.newP10 && actual <= rd.newP90)
				r.posLegacy = append(r.posLegacy, float64(rd.claimed-1))
				r.posNew = append(r.posNew, float64(rd.aheadAtJoin))
				r.posActual = append(r.posActual, float64(r.boardedCount-rd.boardedAtCount))
			}
			r.boardedCount++
			r.boardedTimes = append(r.boardedTimes, e.At)
			for id, at := range r.ahead {
				if id != e.CheckInID {
					at.boardings++
				}
			}
			r.state = queueest.Boarded(r.state, 1, r.p)
		} else {
			for id, at := range r.ahead {
				if id != e.CheckInID && hadKey && sortKey < at.claimed {
					at.gone++
				}
			}
			r.state = queueest.Left(r.state, 1)
		}
		delete(r.active, e.CheckInID)
		delete(r.ahead, e.CheckInID)
		r.state = queueest.ClampTracked(r.state, len(r.active))

		delete(r.lActive, e.CheckInID)
		r.legacyRecomputeMax()

	case queueest.EventCorrected:
		if _, ok := r.active[e.CheckInID]; ok {
			r.active[e.CheckInID] = e.Position
			if at, ok := r.ahead[e.CheckInID]; ok {
				at.ahead = queueest.AheadAfterCorrection(e.Position, r.trackedAhead(e.Position), r.state.Mean)
				at.claimed = e.Position
				at.boardings = 0
				at.gone = 0
			}
			r.lActive[e.CheckInID] = e.Position
			r.legacyRecomputeMax()
		}

	case queueest.EventObserved:
		if r.hasObs {
			if dt := e.At.Sub(r.lastObsAt).Minutes(); dt >= 0.5 {
				r.gain.Update(dt, float64(e.QueueSize)-r.state.Mean)
			}
		}
		rq := r.p.ObsNoiseStudent
		if e.Verified {
			rq = r.p.ObsNoiseVerified
		}
		r.state = queueest.Observe(r.state, float64(e.QueueSize), rq, r.p)
		r.lastObsAt = e.At
		r.hasObs = true

		r.lObserved = e.QueueSize
		r.lHasObs = true
	}
}

// sample records a size comparison at t.
func (r *replay) sample(t time.Time, truth int, hasTruth bool) {
	lambda := r.lambdaAt(t)
	s := queueest.Predict(r.state, t, lambda, r.serviceMu(t), r.p)
	lo, hi := queueest.Interval(s, 1.28)
	r.sizeSamples = append(r.sizeSamples, sizeSample{
		at:        t,
		truth:     truth,
		hasTruth:  hasTruth,
		legacy:    r.legacySize(),
		mean:      s.Mean,
		lo:        lo,
		hi:        hi,
		ageBucket: ageBucket(r.lastObsAt, t, r.hasObs),
	})
}

func ageBucket(lastObs, t time.Time, hasObs bool) string {
	if !hasObs {
		return "15+"
	}
	age := t.Sub(lastObs).Minutes()
	switch {
	case age < 5:
		return "0-5"
	case age < 15:
		return "5-15"
	default:
		return "15+"
	}
}

// summary aggregates one replay.
type summary struct {
	legacyMAE, newMAE   float64
	legacyMAPE, newMAPE float64
	coverage            float64
	width               float64
	truthSamples        int

	waitLegacyMAE, waitNewMAE float64
	waitCovLegacy, waitCovNew float64
	waitN                     int

	posLegacyMAE, posNewMAE float64
	posN                    int

	stale map[string]staleStat
}

type staleStat struct {
	legacyMAE, newMAE float64
	n                 int
}

func (r *replay) summarize() summary {
	s := summary{stale: map[string]staleStat{}}
	type acc struct {
		legacy, new, legacyAPE, newAPE, width float64
		n, covered                            int
		truth                                 int
	}
	size := map[string]*acc{"all": {}}
	for _, smp := range r.sizeSamples {
		if !smp.hasTruth {
			continue
		}
		a := size["all"]
		a.legacy += math.Abs(smp.legacy - float64(smp.truth))
		a.new += math.Abs(smp.mean - float64(smp.truth))
		denom := math.Max(1, float64(smp.truth))
		a.legacyAPE += math.Abs(smp.legacy-float64(smp.truth)) / denom
		a.newAPE += math.Abs(smp.mean-float64(smp.truth)) / denom
		a.width += smp.hi - smp.lo
		if float64(smp.truth) >= smp.lo && float64(smp.truth) <= smp.hi {
			a.covered++
		}
		a.n++
		a.truth = smp.truth

		st := s.stale[smp.ageBucket]
		st.legacyMAE += math.Abs(smp.legacy - float64(smp.truth))
		st.newMAE += math.Abs(smp.mean - float64(smp.truth))
		st.n++
		s.stale[smp.ageBucket] = st
	}
	if a := size["all"]; a.n > 0 {
		s.legacyMAE = a.legacy / float64(a.n)
		s.newMAE = a.new / float64(a.n)
		s.legacyMAPE = 100 * a.legacyAPE / float64(a.n)
		s.newMAPE = 100 * a.newAPE / float64(a.n)
		s.coverage = float64(a.covered) / float64(a.n)
		s.width = a.width / float64(a.n)
		s.truthSamples = a.n
	}
	for k, st := range s.stale {
		if st.n > 0 {
			st.legacyMAE /= float64(st.n)
			st.newMAE /= float64(st.n)
			s.stale[k] = st
		}
	}

	if n := len(r.waitActual); n > 0 {
		for i := 0; i < n; i++ {
			s.waitLegacyMAE += math.Abs(r.waitLegacy[i] - r.waitActual[i])
			s.waitNewMAE += math.Abs(r.waitNew[i] - r.waitActual[i])
			if r.waitCovL[i] {
				s.waitCovLegacy++
			}
			if r.waitCovN[i] {
				s.waitCovNew++
			}
		}
		s.waitLegacyMAE /= float64(n)
		s.waitNewMAE /= float64(n)
		s.waitCovLegacy /= float64(n)
		s.waitCovNew /= float64(n)
		s.waitN = n
	}

	if n := len(r.posActual); n > 0 {
		for i := 0; i < n; i++ {
			s.posLegacyMAE += math.Abs(r.posLegacy[i] - r.posActual[i])
			s.posNewMAE += math.Abs(r.posNew[i] - r.posActual[i])
		}
		s.posLegacyMAE /= float64(n)
		s.posNewMAE /= float64(n)
		s.posN = n
	}
	return s
}

// runReplay replays one dataset and returns the summary plus the replay for
// plotting.
func runReplay(d *dataset, p queueest.Params, step time.Duration, lite bool) (*replay, summary) {
	r := newReplay(p, "", d.events, lite)
	next := d.start
	for _, e := range d.events {
		for !next.After(e.At) && next.Before(d.end) {
			truth, ok := d.truthAt(next)
			r.sample(next, truth, ok)
			next = next.Add(step)
		}
		r.process(e)
		if e.Type == queueest.EventJoined {
			truth, ok := d.truthAt(e.At)
			r.sample(e.At, truth, ok)
		}
	}
	for next.Before(d.end) {
		truth, ok := d.truthAt(next)
		r.sample(next, truth, ok)
		next = next.Add(step)
	}
	debugSamples(r)
	return r, r.summarize()
}
