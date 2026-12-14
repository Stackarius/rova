package coordination

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"rova/api/internal/domain"
)

// Evaluate runs every rule over one snapshot and returns deduplicated,
// deterministically ordered candidates. It performs no I/O and changes nothing.
func Evaluate(in Input, th Thresholds) []Candidate {
	th = withDefaults(th)

	byKey := map[string]Candidate{}
	add := func(list []Candidate) {
		for _, cand := range list {
			if existing, ok := byKey[cand.DedupeKey]; !ok || better(cand, existing) {
				byKey[cand.DedupeKey] = cand
			}
		}
	}
	add(evaluateCapacity(in, th))
	add(evaluateAllocation(in, th))
	add(evaluateDisruption(in, th))
	add(evaluateRouteCoverage(in, th))
	add(evaluateProviderUpdates(in, th))

	out := make([]Candidate, 0, len(byKey))
	for _, cand := range byKey {
		out = append(out, cand)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.Priority.Rank() != b.Priority.Rank() {
			return a.Priority.Rank() > b.Priority.Rank()
		}
		if a.Confidence != b.Confidence {
			return a.Confidence > b.Confidence
		}
		if a.Type != b.Type {
			return a.Type < b.Type
		}
		return a.DedupeKey < b.DedupeKey
	})
	return out
}

func withDefaults(th Thresholds) Thresholds {
	d := DefaultThresholds()
	if th.CapacityQueueMin <= 0 {
		th.CapacityQueueMin = d.CapacityQueueMin
	}
	if th.CapacityQueueHigh <= 0 {
		th.CapacityQueueHigh = d.CapacityQueueHigh
	}
	if th.CapacityWaitMin <= 0 {
		th.CapacityWaitMin = d.CapacityWaitMin
	}
	if th.CapacityCriticalQueue <= 0 {
		th.CapacityCriticalQueue = d.CapacityCriticalQueue
	}
	if th.CapacityCriticalWait <= 0 {
		th.CapacityCriticalWait = d.CapacityCriticalWait
	}
	if th.RouteDemandMin <= 0 {
		th.RouteDemandMin = d.RouteDemandMin
	}
	if th.RouteDemandHigh <= 0 {
		th.RouteDemandHigh = d.RouteDemandHigh
	}
	if th.CapacityTTL <= 0 {
		th.CapacityTTL = d.CapacityTTL
	}
	if th.AllocationTTL <= 0 {
		th.AllocationTTL = d.AllocationTTL
	}
	if th.DisruptionTTL <= 0 {
		th.DisruptionTTL = d.DisruptionTTL
	}
	if th.RouteTTL <= 0 {
		th.RouteTTL = d.RouteTTL
	}
	if th.ProviderUpdateTTL <= 0 {
		th.ProviderUpdateTTL = d.ProviderUpdateTTL
	}
	if th.DismissedCooldown <= 0 {
		th.DismissedCooldown = d.DismissedCooldown
	}
	if th.ExpiredCooldown <= 0 {
		th.ExpiredCooldown = d.ExpiredCooldown
	}
	return th
}

func better(a, b Candidate) bool {
	if a.Priority.Rank() != b.Priority.Rank() {
		return a.Priority.Rank() > b.Priority.Rank()
	}
	return a.Confidence > b.Confidence
}

// --- A. Increase capacity -------------------------------------------------

func evaluateCapacity(in Input, th Thresholds) []Candidate {
	out := []Candidate{}
	for _, st := range in.Stations {
		// A missing observation is missing information, never an empty queue.
		if !st.HasObservation {
			continue
		}
		assess := AssessStation(in.Now, st)
		size := assess.QueueSize
		if size < th.CapacityQueueMin {
			continue
		}

		wait := assess.Wait
		waitMin := 0
		if wait.Available {
			waitMin = wait.PointMinutes
		}
		if wait.Available && waitMin < th.CapacityWaitMin && size < th.CapacityQueueHigh {
			continue
		}

		managedCapacity := st.AvailableVehicles * st.AvgCapacity
		capacityShort := st.AvailableVehicles == 0 || managedCapacity < size
		if !capacityShort {
			continue
		}

		trend := assess.Trend
		score := assess.Confidence.Score
		reasons := append([]string{}, assess.Confidence.Reasons...)
		if trend == "GROWING" {
			score += 5
			reasons = append(reasons, "queue is growing")
		}
		if st.AvailableVehicles == 0 {
			score += 5
			reasons = append(reasons, "no managed vehicle is available at the station")
		}
		if !wait.Available {
			score -= 20
			reasons = append(reasons, "wait estimate unavailable")
		}

		freshness := observationFreshness(in.Now, st.ObservedAt)
		switch freshness {
		case domain.FreshnessStale:
			if score > 45 {
				score = 45
			}
		case domain.FreshnessAging:
			if score > 70 {
				score = 70
			}
		}
		score = clampScore(score)

		limitations := []string{}
		if freshness != domain.FreshnessRecent {
			limitations = append(limitations, "latest queue observation is "+strings.ToLower(freshness))
		}
		if !wait.Available {
			limitations = append(limitations, "no service-rate evidence for a wait estimate")
		}
		if st.AvailableVehicles == 0 {
			limitations = append(limitations, "no managed fleet vehicle is currently available at this station")
		}

		desc := fmt.Sprintf("%s has an estimated queue of %d (%s).", st.Name, size, trendWord(trend))
		if wait.Available {
			desc += fmt.Sprintf(" Estimated wait is about %d minutes.", waitMin)
		}
		desc += " Reported managed capacity appears insufficient for the current queue."

		arrivals := 0.0
		if st.JoinsLast15 > 0 {
			arrivals = float64(st.JoinsLast15) / 15
		}

		out = append(out, Candidate{
			Type:            TypeIncreaseCapacity,
			Priority:        capacityPriority(th, size, waitMin, trend, score, wait.Available),
			Title:           "Queue pressure at " + st.Name,
			Description:     desc,
			SuggestedAction: "Review available transport capacity at this station.",
			StationID:       st.ID,
			DedupeKey:       fmt.Sprintf("%s:station:%s", TypeIncreaseCapacity, st.ID),
			Confidence:      score,
			ConfidenceLevel: ConfidenceLevelFor(score),
			ExpiresIn:       th.CapacityTTL,
			Evidence: Evidence{
				DataSources:           []string{"queue observations", "queue check-ins", "managed fleet vehicles"},
				Limitations:           limitations,
				ConfidenceReasons:     reasons,
				QueueSize:             size,
				ReportedQueueSize:     st.QueueSize,
				ActiveCheckIns:        st.ActiveCheckIns,
				QueueTrend:            trend,
				WaitMinutes:           waitMin,
				WaitAvailable:         wait.Available,
				ArrivalsPerMinute:     arrivals,
				BoardingsLastHour:     st.BoardingsLastHour,
				AvailableVehicles:     st.AvailableVehicles,
				AverageCapacity:       st.AvgCapacity,
				ManagedCapacity:       managedCapacity,
				ObservationAgeMinutes: observationAgeMinutes(in.Now, st.ObservedAt),
				ObservationFreshness:  freshness,
				ObservationSource:     st.ObservationSource,
				ObservationVerified:   st.ObservationVerified,
			},
		})
	}
	return out
}

func capacityPriority(th Thresholds, size, waitMin int, trend string, confidence int, waitAvailable bool) Priority {
	switch {
	case confidence >= 70 && trend == "GROWING" && waitAvailable &&
		waitMin >= th.CapacityCriticalWait && size >= th.CapacityCriticalQueue:
		return PriorityCritical
	case confidence >= 50 && ((waitAvailable && waitMin >= 20) || (size >= th.CapacityQueueHigh && trend == "GROWING")):
		return PriorityHigh
	case (waitAvailable && waitMin >= th.CapacityWaitMin) || size >= th.CapacityQueueMin:
		return PriorityMedium
	default:
		return PriorityLow
	}
}

// --- B. Review vehicle allocation -----------------------------------------

func evaluateAllocation(in Input, th Thresholds) []Candidate {
	out := []Candidate{}
	stations := stationMap(in.Stations)
	for _, rec := range in.Allocations {
		// A concrete eligible managed-fleet vehicle must exist. Independent
		// provider vehicles never enter this path (they are not in the fleet
		// table the allocation engine reads).
		if rec.SuggestedVehicle == "" {
			continue
		}
		score := 55
		switch rec.Confidence {
		case "HIGH":
			score = 75
		case "MEDIUM":
			score = 55
		default:
			score = 35
		}
		reasons := []string{"managed fleet allocation model raised this transfer"}
		limitations := []string{"advisory only: no vehicle assignment is changed automatically"}
		for _, warning := range rec.Warnings {
			limitations = append(limitations, warning)
			if strings.Contains(strings.ToLower(warning), "stale") {
				score -= 15
				reasons = append(reasons, "supporting queue data is stale")
			}
		}
		if receiver, ok := stations[rec.ToStationID]; ok && receiver.HasObservation {
			qc := stationConfidence(in.Now, *receiver)
			if qc.Score < score {
				score = (score + qc.Score) / 2
				reasons = append(reasons, "confidence limited by receiver station evidence")
			}
		}
		score = clampScore(score)

		priority := PriorityMedium
		switch {
		case score >= 70 && rec.ReceiverWaitMin >= 20:
			priority = PriorityHigh
		case rec.Confidence == "LOW" || score < 40:
			priority = PriorityLow
		}

		desc := rec.Reason
		if desc == "" {
			desc = fmt.Sprintf("%s has higher reported demand than %s.", rec.ToStationName, rec.FromStationName)
		}

		out = append(out, Candidate{
			Type:            TypeReviewVehicleAllocation,
			Priority:        priority,
			Title:           "Review vehicle allocation for " + rec.ToStationName,
			Description:     desc,
			SuggestedAction: "Review whether an eligible vehicle can be reassigned.",
			StationID:       rec.ToStationID,
			DedupeKey:       fmt.Sprintf("%s:station:%s:donor:%s", TypeReviewVehicleAllocation, rec.ToStationID, rec.FromStationID),
			Confidence:      score,
			ConfidenceLevel: ConfidenceLevelFor(score),
			ExpiresIn:       th.AllocationTTL,
			Evidence: Evidence{
				DataSources:         []string{"managed fleet vehicles", "queue observations", "allocation engine"},
				Limitations:         limitations,
				ConfidenceReasons:   reasons,
				DonorStationID:      rec.FromStationID,
				DonorStationName:    rec.FromStationName,
				ReceiverWaitMinutes: rec.ReceiverWaitMin,
				DonorWaitMinutes:    rec.DonorWaitMin,
				SuggestedVehicle:    rec.SuggestedVehicleR,
				ManagedFleetOnly:    true,
				AllocationReason:    rec.Reason,
				Warnings:            rec.Warnings,
			},
		})
	}
	return out
}

// --- C. Investigate service disruption ------------------------------------

func evaluateDisruption(in Input, th Thresholds) []Candidate {
	history := map[string][]StatusChange{}
	for _, change := range in.StatusChanges {
		history[change.ServiceID] = append(history[change.ServiceID], change)
	}
	out := []Candidate{}
	for _, svc := range in.Services {
		// UNKNOWN is never treated as unavailable; stale data goes to the
		// provider-update rule instead of being called a disruption.
		if svc.Availability != domain.AvailabilityUnavailable || svc.IsStale() {
			continue
		}
		changes := history[svc.ID]
		lastUnavailable := -1
		unavailableReports := 0
		for i, change := range changes {
			if strings.EqualFold(change.Status, string(domain.ServiceUnavailable)) {
				lastUnavailable = i
				unavailableReports++
			}
		}
		previouslyAvailable := false
		for i := 0; i < lastUnavailable; i++ {
			if strings.EqualFold(changes[i].Status, string(domain.ServiceAvailable)) {
				previouslyAvailable = true
			}
		}
		if !previouslyAvailable && unavailableReports < 2 {
			continue
		}

		score := 50
		reasons := []string{"service is currently reported unavailable"}
		if svc.Freshness == domain.FreshnessRecent {
			score += 10
			reasons = append(reasons, "availability report is fresh")
		}
		if previouslyAvailable {
			score += 10
			reasons = append(reasons, "service was previously reported available")
		}
		if unavailableReports >= 2 {
			score += 10
			reasons = append(reasons, "multiple recent unavailable reports")
		}
		score = clampScore(score)

		priority := PriorityMedium
		if unavailableReports >= 2 || previouslyAvailable {
			priority = PriorityHigh
		}

		previous := ""
		if lastUnavailable > 0 {
			previous = changes[lastUnavailable-1].Status
		}
		out = append(out, Candidate{
			Type:            TypeInvestigateServiceDisruption,
			Priority:        priority,
			Title:           "Investigate reported disruption: " + svc.Name,
			Description:     fmt.Sprintf("%s (%s) is reported unavailable.", svc.Name, svc.ProviderName),
			SuggestedAction: "Investigate the reported service disruption and confirm current operating conditions.",
			ProviderID:      svc.ProviderID,
			DedupeKey:       fmt.Sprintf("%s:service:%s", TypeInvestigateServiceDisruption, svc.ID),
			Confidence:      score,
			ConfidenceLevel: ConfidenceLevelFor(score),
			ExpiresIn:       th.DisruptionTTL,
			Evidence: Evidence{
				DataSources:            []string{"provider availability reports", "transport status audit history"},
				Limitations:            []string{"a reported disruption is not independently confirmed until a coordinator checks it"},
				ConfidenceReasons:      reasons,
				ServiceID:              svc.ID,
				ServiceName:            svc.Name,
				ProviderName:           svc.ProviderName,
				ProviderIsDemo:         svc.ProviderDemo,
				ServiceAvailability:    string(svc.Availability),
				ServiceFreshness:       svc.Freshness,
				ServiceStatusUpdatedAt: svc.StatusUpdatedAt,
				PreviousStatus:         previous,
				UnavailableReports:     unavailableReports,
			},
		})
	}
	return out
}

// --- D. Review route coverage ---------------------------------------------

func evaluateRouteCoverage(in Input, th Thresholds) []Candidate {
	stations := stationMap(in.Stations)
	out := []Candidate{}
	for _, rt := range in.Routes {
		origin := stations[rt.OriginStationID]
		dest := stations[rt.DestinationStationID]

		originSize, destSize := 0, 0
		if origin != nil {
			originSize = origin.EstimatedSize()
		}
		if dest != nil {
			destSize = dest.EstimatedSize()
		}
		demand := originSize
		if destSize > demand {
			demand = destSize
		}
		if demand < th.RouteDemandMin {
			continue
		}
		// Demand evidence must be reasonably current - stale numbers cannot
		// justify a coverage recommendation.
		if !freshDemand(in, origin) && !freshDemand(in, dest) {
			continue
		}

		matching, available, unknown := 0, 0, 0
		for _, svc := range in.Services {
			onRoute := svc.RouteID == rt.ID ||
				(svc.OriginStationID == rt.OriginStationID && svc.DestinationStationID == rt.DestinationStationID)
			if !onRoute {
				continue
			}
			matching++
			switch svc.Availability {
			case domain.AvailabilityAvailable, domain.AvailabilityLimited:
				available++
			case domain.AvailabilityUnknown:
				unknown++
			}
		}
		// If services exist but every report is stale, the gap is information,
		// not coverage - the provider-update rule handles it.
		if matching > 0 && available == 0 && unknown == matching {
			continue
		}
		if available > 1 {
			continue
		}
		if available == 1 && demand < th.RouteDemandHigh {
			continue
		}

		score := 35
		reasons := []string{"route endpoints show current demand"}
		if origin != nil && origin.HasObservation {
			qc := stationConfidence(in.Now, *origin)
			if qc.Score > score {
				score = qc.Score
			}
		}
		if dest != nil && dest.HasObservation {
			qc := stationConfidence(in.Now, *dest)
			if qc.Score > score {
				score = qc.Score
			}
		}
		if available == 0 {
			score += 5
			reasons = append(reasons, "no listed service currently reports availability")
		}
		score = clampScore(score)

		limitations := []string{}
		if matching == 0 {
			limitations = append(limitations, "no service is listed for this route; this does not prove that no transport operates")
		}
		if available == 0 && matching > 0 {
			limitations = append(limitations, "listed services report no current availability")
		}

		priority := PriorityMedium
		if demand >= th.RouteDemandHigh && score >= 50 {
			priority = PriorityHigh
		}

		out = append(out, Candidate{
			Type:            TypeReviewRouteCoverage,
			Priority:        priority,
			Title:           "Review transport coverage: " + rt.Name,
			Description:     fmt.Sprintf("%s shows demand at its endpoints while matching transport services appear insufficient.", rt.Name),
			SuggestedAction: "Review transport coverage for this route.",
			RouteID:         rt.ID,
			DedupeKey:       fmt.Sprintf("%s:route:%s", TypeReviewRouteCoverage, rt.ID),
			Confidence:      score,
			ConfidenceLevel: ConfidenceLevelFor(score),
			ExpiresIn:       th.RouteTTL,
			Evidence: Evidence{
				DataSources:          []string{"queue observations", "queue check-ins", "transport services", "routes"},
				Limitations:          limitations,
				ConfidenceReasons:    reasons,
				RouteName:            rt.Name,
				OriginQueueSize:      originSize,
				DestinationQueueSize: destSize,
				MatchingServices:     matching,
				AvailableServices:    available,
			},
		})
	}
	return out
}

func freshDemand(in Input, st *StationInput) bool {
	if st == nil {
		return false
	}
	if st.ActiveCheckIns >= 3 {
		return true
	}
	return st.HasObservation && st.ObservedAt != nil &&
		in.Now.Sub(*st.ObservedAt) <= time.Duration(domain.FreshAgingMinutes)*time.Minute
}

// --- E. Request provider update -------------------------------------------

func evaluateProviderUpdates(in Input, th Thresholds) []Candidate {
	type agg struct {
		name            string
		isDemo          bool
		total           int
		stale           int
		missingCapacity int
		missingStatus   int
		oldest          *time.Time
	}
	aggs := map[string]*agg{}
	for _, svc := range in.Services {
		a := aggs[svc.ProviderID]
		if a == nil {
			a = &agg{name: svc.ProviderName, isDemo: svc.ProviderDemo}
			aggs[svc.ProviderID] = a
		}
		a.total++
		if svc.IsStale() {
			a.stale++
		}
		if svc.Capacity == nil {
			a.missingCapacity++
		}
		if svc.StatusUpdatedAt == nil {
			a.missingStatus++
		}
		if svc.StatusUpdatedAt != nil && (a.oldest == nil || svc.StatusUpdatedAt.Before(*a.oldest)) {
			a.oldest = svc.StatusUpdatedAt
		}
	}

	out := []Candidate{}
	for providerID, a := range aggs {
		if a.stale == 0 && a.missingStatus == 0 && a.missingCapacity == 0 {
			continue
		}
		score := 80
		reasons := []string{}
		if a.stale > 0 {
			reasons = append(reasons, "one or more services have stale availability")
		} else {
			score = 55
			reasons = append(reasons, "operational information is incomplete")
		}
		if a.missingStatus > 0 {
			reasons = append(reasons, "some services have never reported a status")
		}
		priority := PriorityLow
		if a.stale > 0 && a.stale == a.total {
			priority = PriorityMedium
		}
		if a.missingStatus > 0 && a.stale > 0 {
			priority = PriorityMedium
		}
		limitations := []string{"availability cannot be assessed reliably until the provider reports again"}
		if a.missingCapacity > 0 {
			limitations = append(limitations, "approximate capacity is missing for some services")
		}

		out = append(out, Candidate{
			Type:     TypeRequestProviderUpdate,
			Priority: priority,
			Title:    "Request an availability update from " + a.name,
			Description: fmt.Sprintf(
				"%d of %d services from %s have stale or missing operational information.",
				a.stale+a.missingStatus, a.total, a.name),
			SuggestedAction: "Request an updated availability report from the provider.",
			ProviderID:      providerID,
			DedupeKey:       fmt.Sprintf("%s:provider:%s", TypeRequestProviderUpdate, providerID),
			Confidence:      clampScore(score),
			ConfidenceLevel: ConfidenceLevelFor(score),
			ExpiresIn:       th.ProviderUpdateTTL,
			Evidence: Evidence{
				DataSources:          []string{"provider availability reports"},
				Limitations:          limitations,
				ConfidenceReasons:    reasons,
				ProviderName:         a.name,
				ProviderIsDemo:       a.isDemo,
				StaleServices:        a.stale,
				TotalServices:        a.total,
				MissingCapacity:      a.missingCapacity,
				MissingStatus:        a.missingStatus,
				OldestStatusUpdateAt: a.oldest,
			},
		})
	}
	return out
}

// --- shared helpers -------------------------------------------------------

func stationMap(stations []StationInput) map[string]*StationInput {
	m := make(map[string]*StationInput, len(stations))
	for i := range stations {
		m[stations[i].ID] = &stations[i]
	}
	return m
}
