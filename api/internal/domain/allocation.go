package domain

import (
	"fmt"
	"sort"
	"strings"
)

// AllocVehicle is the minimal vehicle view used by the allocation engine.
type AllocVehicle struct {
	ID                  string
	RegistrationNumber  string
	Capacity            int
	StationID           string
	Status              VehicleStatus
	HasActiveDeployment bool
}

// StationDemand is the per-station aggregate fed to the allocation engine.
type StationDemand struct {
	StationID      string
	StationName    string
	QueueSize      int
	AgeMinutes     int
	HasObservation bool
}

// Recommendation is an advisory (never auto-dispatched) fleet transfer suggestion.
type Recommendation struct {
	ID                string   `json:"id"`
	FromStationID     string   `json:"fromStationId"`
	FromStationName   string   `json:"fromStationName"`
	ToStationID       string   `json:"toStationId"`
	ToStationName     string   `json:"toStationName"`
	SuggestedVehicle  string   `json:"suggestedVehicleId,omitempty"`
	SuggestedVehicleR string   `json:"suggestedVehicleRegistration,omitempty"`
	Reason            string   `json:"reason"`
	Confidence        string   `json:"confidence"`
	Warnings          []string `json:"warnings"`
	ReceiverWaitMin   int      `json:"receiverWaitMin"`
	DonorWaitMin      int      `json:"donorWaitMin"`
	DemandScore       float64  `json:"demandScore"`
}

// MinCoverageBuses is the number of buses a donor station should keep available.
const MinCoverageBuses = 1

// GenerateRecommendations applies a simple, transparent rule-based model.
//
// Rules:
//  1. A receiver is a station whose estimated wait is high or whose queue is
//     large relative to the buses available there.
//  2. A donor is a station that (a) still keeps MinCoverageBuses available
//     after giving one up and (b) has lower demand than the receiver.
//  3. We never recommend emptying a donor station.
//  4. Stale queue data lowers confidence and adds a warning.
func GenerateRecommendations(stations []StationDemand, vehicles []AllocVehicle) []Recommendation {
	type stationState struct {
		demand   StationDemand
		avail    int
		avgCap   int
		vehicles []AllocVehicle
	}

	states := make(map[string]*stationState, len(stations))
	for _, d := range stations {
		states[d.StationID] = &stationState{demand: d}
	}
	for _, v := range vehicles {
		st, ok := states[v.StationID]
		if !ok {
			continue
		}
		available := !v.HasActiveDeployment &&
			(v.Status == VehicleAtHome || v.Status == VehicleBoarding || v.Status == VehicleFull)
		if available {
			st.avail++
			st.avgCap += v.Capacity
			st.vehicles = append(st.vehicles, v)
		}
	}

	for _, st := range states {
		if st.avail > 0 {
			st.avgCap = st.avgCap / st.avail
		}
	}

	// Score each station by estimated wait (with-demand only).
	type scored struct {
		id   string
		wait int
		st   *stationState
	}
	var withDemand []scored
	for id, st := range states {
		if st.demand.HasObservation && st.demand.QueueSize > 0 {
			est := EstimateWait(st.demand.QueueSize, st.avail, st.avgCap, 0)
			wait := est.PointMinutes
			if !est.Available {
				// No buses at all with a live queue: treat as severe.
				wait = st.demand.QueueSize * 2
			}
			withDemand = append(withDemand, scored{id: id, wait: wait, st: st})
		}
	}
	sort.Slice(withDemand, func(i, j int) bool {
		return withDemand[i].wait > withDemand[j].wait
	})

	var recs []Recommendation
	usedDonors := map[string]bool{}

	for _, recv := range withDemand {
		r := recv.st
		rEst := EstimateWait(r.demand.QueueSize, r.avail, r.avgCap, 0)
		recvWait := rEst.PointMinutes
		if !rEst.Available {
			recvWait = r.demand.QueueSize * 2
		}
		// Only bother when demand is meaningful.
		if recvWait < 8 && r.demand.QueueSize < 15 {
			continue
		}

		// Find the best donor: spare coverage, lower wait, not reused.
		var best *stationState
		bestWait := 0
		for id, st := range states {
			if id == recv.id || usedDonors[id] {
				continue
			}
			if !st.demand.HasObservation {
				continue
			}
			if st.avail <= MinCoverageBuses {
				continue
			}
			dEst := EstimateWait(st.demand.QueueSize, st.avail, st.avgCap, 0)
			dWait := dEst.PointMinutes
			if !dEst.Available {
				dWait = st.demand.QueueSize * 2
			}
			// Donor must carry meaningfully less pressure than the receiver.
			if dWait+5 > recvWait && st.demand.QueueSize >= r.demand.QueueSize {
				continue
			}
			if best == nil || dWait < bestWait {
				best = st
				bestWait = dWait
			}
		}
		if best == nil {
			continue
		}

		usedDonors[best.demand.StationID] = true

		warnings := []string{}
		confidence := "HIGH"
		if IsStale(minutesToDuration(r.demand.AgeMinutes)) {
			warnings = append(warnings, fmt.Sprintf("%s queue data is stale (%d min old)", r.demand.StationName, r.demand.AgeMinutes))
			confidence = "LOW"
		}
		if IsStale(minutesToDuration(best.demand.AgeMinutes)) {
			warnings = append(warnings, fmt.Sprintf("%s queue data is stale (%d min old)", best.demand.StationName, best.demand.AgeMinutes))
			confidence = "LOW"
		}
		if r.avail == 0 {
			warnings = append(warnings, fmt.Sprintf("%s currently has no available buses", r.demand.StationName))
			if confidence == "HIGH" {
				confidence = "MEDIUM"
			}
		}

		// Choose a concrete vehicle from the donor station, if any.
		var chosen *AllocVehicle
		for i := range best.vehicles {
			v := best.vehicles[i]
			if v.Status == VehicleAtHome || v.Status == VehicleBoarding || v.Status == VehicleFull {
				chosen = &best.vehicles[i]
				break
			}
		}

		rec := Recommendation{
			ID:              fmt.Sprintf("rec-%s-%s", shortID(best.demand.StationID), shortID(r.demand.StationID)),
			FromStationID:   best.demand.StationID,
			FromStationName: best.demand.StationName,
			ToStationID:     r.demand.StationID,
			ToStationName:   r.demand.StationName,
			Reason: fmt.Sprintf(
				"%s has higher reported demand (est. wait %d min, queue %d) while %s has spare capacity (est. wait %d min, %d available bus(es)) and can retain minimum coverage.",
				r.demand.StationName, recvWait, r.demand.QueueSize,
				best.demand.StationName, bestWait, best.avail-1,
			),
			Confidence:      confidence,
			Warnings:        warnings,
			ReceiverWaitMin: recvWait,
			DonorWaitMin:    bestWait,
			DemandScore:     float64(r.demand.QueueSize) + float64(recvWait),
		}
		if chosen != nil {
			rec.SuggestedVehicle = chosen.ID
			rec.SuggestedVehicleR = chosen.RegistrationNumber
		}
		recs = append(recs, rec)
	}

	return recs
}

func shortID(id string) string {
	id = strings.ReplaceAll(id, "-", "")
	if len(id) > 8 {
		return id[:8]
	}
	return id
}
