package queueest

import "math"

// AheadAtJoin clamps a rider's claimed place to what is physically tracked and
// to the estimated line size.
//
// ahead = claimedPosition - 1, then clamped to
// [min(trackedAhead, ceil(meanAtJoin)), ceil(meanAtJoin)].
//
// The tracked count is a lower bound only while it is below the smoothed size.
// Check-ins can be phantom (riders who left without an event, expired but not
// swept), and adoption is never 100%, so a tracked count above the estimate is
// not trusted over the estimate itself.
func AheadAtJoin(claimedPosition, trackedAhead int, meanAtJoin float64) int {
	if claimedPosition < 1 {
		claimedPosition = 1
	}
	if trackedAhead < 0 {
		trackedAhead = 0
	}
	ahead := claimedPosition - 1
	hi := int(math.Ceil(meanAtJoin))
	if hi < 0 {
		hi = 0
	}
	if ahead > hi {
		ahead = hi
	}
	lo := trackedAhead
	if lo > hi {
		lo = hi
	}
	if ahead < lo {
		ahead = lo
	}
	return ahead
}

// PeopleAhead derives how many riders are ahead of a student now.
//
//	aheadNow = max(0, aheadAtJoin - boardingsSinceJoin - trackedAheadGone)
//
// boardingsSinceJoin counts BOARDED signals after the join (all riders when the
// operator validates everyone). trackedAheadGone counts riders who LEFT or
// EXPIRED with a lower sort key after the join. POSITION_CORRECTED events reset
// aheadAtJoin (and the counters) as of the correction time.
func PeopleAhead(aheadAtJoin, boardingsSinceJoin, trackedAheadGone int) int {
	ahead := aheadAtJoin - boardingsSinceJoin - trackedAheadGone
	if ahead < 0 {
		return 0
	}
	return ahead
}

// AheadAfterCorrection returns the reset aheadAtJoin after a correction.
func AheadAfterCorrection(correctedPosition, trackedAhead int, mean float64) int {
	return AheadAtJoin(correctedPosition, trackedAhead, mean)
}

// PositionInterval converts the state interval to a 1-based position range.
func PositionInterval(mean, variance, z float64) (lo, hi int) {
	s := State{Mean: mean, Var: variance}
	l, h := Interval(s, z)
	return int(math.Floor(l)) + 1, int(math.Ceil(h)) + 1
}

// DepartureSemantics documents how a departure affects the line:
//
//   - Line size drops by exactly 1.
//   - Every rider behind the departing sort key moves up by 1.
//   - Riders ahead are unchanged.
//   - No rider is renumbered in storage; the shift is derived per rider.
func DepartureSemantics(sortKey, riderSortKey int) (sizeDelta, aheadDelta int) {
	if riderSortKey > sortKey {
		return -1, -1
	}
	return -1, 0
}
