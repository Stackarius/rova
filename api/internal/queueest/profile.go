package queueest

import "time"

// ProfileKey identifies one arrival-rate bucket.
type ProfileKey struct {
	Station string
	Day     int // time.Weekday
	Hour    int
}

// ProfileCell is an EWMA arrival rate for one bucket.
type ProfileCell struct {
	Rate     float64 // arrivals per minute
	Samples  int
	LastSeen time.Time
}

// LambdaProfile learns per (station, day-of-week, hour) arrival rates from
// JOINED events using an EWMA. It falls back to a global default until a
// bucket has enough samples.
type LambdaProfile struct {
	Alpha      float64
	MinSamples int
	Default    float64
	Cells      map[ProfileKey]ProfileCell
}

// NewLambdaProfile builds an empty profile.
func NewLambdaProfile(alpha float64, minSamples int, def float64) *LambdaProfile {
	if alpha <= 0 || alpha > 1 {
		alpha = 0.2
	}
	if minSamples < 1 {
		minSamples = 1
	}
	if def < 0 {
		def = 0
	}
	return &LambdaProfile{
		Alpha:      alpha,
		MinSamples: minSamples,
		Default:    def,
		Cells:      map[ProfileKey]ProfileCell{},
	}
}

// NewLambdaProfileFromParams builds a profile from estimator parameters.
func NewLambdaProfileFromParams(p Params) *LambdaProfile {
	return NewLambdaProfile(p.LambdaProfileEWMA, p.LambdaProfileMinSamples, p.DefaultLambdaPerMin)
}

// Update feeds one observed arrival rate sample (arrivals per minute) for the
// bucket containing t.
func (p *LambdaProfile) Update(station string, t time.Time, arrivalsPerMin float64) {
	if p == nil || arrivalsPerMin < 0 {
		return
	}
	if p.Cells == nil {
		p.Cells = map[ProfileKey]ProfileCell{}
	}
	key := ProfileKey{Station: station, Day: int(t.Weekday()), Hour: t.Hour()}
	cell := p.Cells[key]
	if cell.Samples == 0 {
		cell.Rate = arrivalsPerMin
	} else {
		cell.Rate = (1-p.Alpha)*cell.Rate + p.Alpha*arrivalsPerMin
	}
	cell.Samples++
	cell.LastSeen = t
	p.Cells[key] = cell
}

// ObserveJoin learns from consecutive joins in the same bucket. The implied
// rate is 1/dt for the gap between joins; implausible gaps are ignored.
func (p *LambdaProfile) ObserveJoin(station string, t time.Time) {
	if p == nil {
		return
	}
	key := ProfileKey{Station: station, Day: int(t.Weekday()), Hour: t.Hour()}
	cell := p.Cells[key]
	if !cell.LastSeen.IsZero() {
		dt := t.Sub(cell.LastSeen).Minutes()
		if dt >= 0.1 && dt <= 120 {
			p.Update(station, t, 1/dt)
		}
	}
	cell = p.Cells[key]
	cell.LastSeen = t
	p.Cells[key] = cell
}

// Rate returns the learned arrival rate for t, or the default when the bucket
// is too sparse.
func (p *LambdaProfile) Rate(station string, t time.Time) float64 {
	if p == nil {
		return 0
	}
	cell, ok := p.Cells[ProfileKey{Station: station, Day: int(t.Weekday()), Hour: t.Hour()}]
	if !ok || cell.Samples < p.MinSamples {
		return p.Default
	}
	return cell.Rate
}
