package queueest

// DriftGain learns the average NET growth rate (riders per minute) that the
// tracked events and the arrival profile fail to explain, from the innovation
// at each absolute observation.
//
// Motivation: JOIN events only come from riders who use the app, while the
// line also grows from untracked walk-ups (and shrinks from untracked
// boardings). Rather than guessing an adoption rate, the estimator watches how
// wrong its prediction was at each staff/student count and folds that into a
// drift term. It is a bias correction, not a physical model: the rate is
// clamped at zero so it can only explain missing growth, never invent
// shrinkage.
type DriftGain struct {
	Rate    float64
	Samples int
	Alpha   float64
}

// Update folds one observation innovation into the drift estimate.
// dtMin is the time since the previous observation: the innovation is spread
// over that window before smoothing.
func (g *DriftGain) Update(dtMin, innovation float64) {
	if dtMin <= 0 {
		return
	}
	alpha := g.Alpha
	if alpha <= 0 || alpha > 1 {
		alpha = 0.2
	}
	implied := innovation / dtMin
	if implied < 0 {
		implied = 0
	}
	if g.Samples == 0 {
		g.Rate = implied
	} else {
		g.Rate = (1-alpha)*g.Rate + alpha*implied
	}
	g.Samples++
}

// RateNow is the current drift estimate (0 before any observation).
func (g *DriftGain) RateNow() float64 {
	if g == nil || g.Samples == 0 {
		return 0
	}
	return g.Rate
}
