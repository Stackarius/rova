// Package coordination implements ROVA's deterministic, rule-based
// recommendation engine for coordinators.
//
// It is pure: the caller supplies a snapshot of operational data and a clock,
// and the engine returns explainable candidates. It never mutates vehicles,
// deployments, provider availability or queue records - ROVA recommends, the
// coordinator decides.
package coordination

import (
	"strconv"
	"time"

	"rova/api/internal/domain"
)

// RecommendationType is the category of an operational recommendation.
type RecommendationType string

const (
	TypeIncreaseCapacity             RecommendationType = "INCREASE_CAPACITY"
	TypeReviewVehicleAllocation      RecommendationType = "REVIEW_VEHICLE_ALLOCATION"
	TypeInvestigateServiceDisruption RecommendationType = "INVESTIGATE_SERVICE_DISRUPTION"
	TypeReviewRouteCoverage          RecommendationType = "REVIEW_ROUTE_COVERAGE"
	TypeRequestProviderUpdate        RecommendationType = "REQUEST_PROVIDER_UPDATE"
)

// Valid reports whether t is a known recommendation type.
func (t RecommendationType) Valid() bool {
	switch t {
	case TypeIncreaseCapacity, TypeReviewVehicleAllocation, TypeInvestigateServiceDisruption,
		TypeReviewRouteCoverage, TypeRequestProviderUpdate:
		return true
	}
	return false
}

// Priority orders recommendations for the coordinator.
type Priority string

const (
	PriorityCritical Priority = "CRITICAL"
	PriorityHigh     Priority = "HIGH"
	PriorityMedium   Priority = "MEDIUM"
	PriorityLow      Priority = "LOW"
)

// Rank returns a comparable weight (higher is more urgent).
func (p Priority) Rank() int {
	switch p {
	case PriorityCritical:
		return 4
	case PriorityHigh:
		return 3
	case PriorityMedium:
		return 2
	case PriorityLow:
		return 1
	}
	return 0
}

// Valid reports whether p is a known priority.
func (p Priority) Valid() bool {
	return p.Rank() > 0
}

// Status is the lifecycle state of a persisted recommendation.
type Status string

const (
	StatusOpen      Status = "OPEN"
	StatusDismissed Status = "DISMISSED"
	StatusResolved  Status = "RESOLVED"
	StatusExpired   Status = "EXPIRED"
)

// Valid reports whether st is a known status.
func (st Status) Valid() bool {
	switch st {
	case StatusOpen, StatusDismissed, StatusResolved, StatusExpired:
		return true
	}
	return false
}

// ConfidenceLevel mirrors the levels already used by the queue confidence model.
type ConfidenceLevel string

const (
	ConfidenceHigh   ConfidenceLevel = "HIGH"
	ConfidenceMedium ConfidenceLevel = "MEDIUM"
	ConfidenceLow    ConfidenceLevel = "LOW"
)

// Thresholds are the engine's tunables. Defaults are conservative and follow
// values already used by the product (12/25 queue bands, 20 minute attention
// wait, 8/15 minute freshness). They can be overridden per deployment.
type Thresholds struct {
	CapacityQueueMin      int
	CapacityQueueHigh     int
	CapacityWaitMin       int
	CapacityCriticalQueue int
	CapacityCriticalWait  int
	RouteDemandMin        int
	RouteDemandHigh       int

	CapacityTTL       time.Duration
	AllocationTTL     time.Duration
	DisruptionTTL     time.Duration
	RouteTTL          time.Duration
	ProviderUpdateTTL time.Duration

	// A dismissed/resolved issue is not recreated while evidence is no worse.
	DismissedCooldown time.Duration
	// An expired issue is not recreated immediately from the same evidence.
	ExpiredCooldown time.Duration
}

// DefaultThresholds returns the product defaults.
func DefaultThresholds() Thresholds {
	return Thresholds{
		CapacityQueueMin:      12, // station UI "moderate" band
		CapacityQueueHigh:     25, // station UI "high" band
		CapacityWaitMin:       10,
		CapacityCriticalQueue: 25,
		CapacityCriticalWait:  30,
		RouteDemandMin:        12,
		RouteDemandHigh:       25,
		CapacityTTL:           2 * time.Hour,
		AllocationTTL:         2 * time.Hour,
		DisruptionTTL:         4 * time.Hour,
		RouteTTL:              6 * time.Hour,
		ProviderUpdateTTL:     12 * time.Hour,
		DismissedCooldown:     6 * time.Hour,
		ExpiredCooldown:       30 * time.Minute,
	}
}

// WithEnv overrides integer thresholds from COORDINATION_* variables. Invalid
// values keep the default, matching the queue tuning conventions.
func (t Thresholds) WithEnv(getenv func(string) string) Thresholds {
	if getenv == nil {
		return t
	}
	t.CapacityQueueMin = envInt(getenv, "COORDINATION_CAPACITY_QUEUE_MIN", t.CapacityQueueMin)
	t.CapacityQueueHigh = envInt(getenv, "COORDINATION_CAPACITY_QUEUE_HIGH", t.CapacityQueueHigh)
	t.CapacityWaitMin = envInt(getenv, "COORDINATION_CAPACITY_WAIT_MIN", t.CapacityWaitMin)
	t.CapacityCriticalQueue = envInt(getenv, "COORDINATION_CRITICAL_QUEUE", t.CapacityCriticalQueue)
	t.CapacityCriticalWait = envInt(getenv, "COORDINATION_CRITICAL_WAIT", t.CapacityCriticalWait)
	t.RouteDemandMin = envInt(getenv, "COORDINATION_ROUTE_DEMAND_MIN", t.RouteDemandMin)
	t.RouteDemandHigh = envInt(getenv, "COORDINATION_ROUTE_DEMAND_HIGH", t.RouteDemandHigh)
	return t
}

func envInt(getenv func(string) string, key string, def int) int {
	raw := getenv(key)
	if raw == "" {
		return def
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v <= 0 {
		return def
	}
	return v
}

// StationInput is a read-only snapshot of one station's operating state.
type StationInput struct {
	ID   string
	Name string

	QueueSize              int
	HasObservation         bool
	ObservedAt             *time.Time
	ObservationSource      string
	ObservationVerified    bool
	PreviousQueueSize      int
	HasPreviousObservation bool
	ObservationsLastHour   int

	ActiveCheckIns    int
	MaxSortKey        int
	BoardingsLastHour int
	JoinsLast15       int
	JoinsPrev15       int

	AvailableVehicles int
	AvgCapacity       int
}

// EstimatedSize mirrors the live queue invariant: the reported count, the
// furthest claimed position and the number of check-ins can never disagree.
// It is never interpreted as zero when no observation exists - callers must
// check HasObservation before treating a queue as measured.
func (s StationInput) EstimatedSize() int {
	size := s.QueueSize
	if s.MaxSortKey > size {
		size = s.MaxSortKey
	}
	if s.ActiveCheckIns > size {
		size = s.ActiveCheckIns
	}
	return size
}

// Trend combines the observation delta with join momentum. GROWING/SHRINKING
// match the existing QueueActivity vocabulary; anything else is STABLE.
func (s StationInput) Trend() string {
	obs := "STABLE"
	if s.HasObservation && s.HasPreviousObservation {
		obs = domain.QueueActivity([]int{s.QueueSize, s.PreviousQueueSize})
	}
	join := "STABLE"
	switch {
	case s.JoinsLast15 >= s.JoinsPrev15+3 && s.JoinsLast15 >= 3:
		join = "GROWING"
	case s.JoinsPrev15 >= s.JoinsLast15+3 && s.JoinsPrev15 >= 3:
		join = "SHRINKING"
	}
	switch {
	case obs == "GROWING" || join == "GROWING":
		return "GROWING"
	case obs == "SHRINKING" || join == "SHRINKING":
		return "SHRINKING"
	default:
		return "STABLE"
	}
}

// ServiceInput is one transport service with its already-derived availability.
// Availability and Freshness must come from domain.DeriveAvailability so the
// engine never introduces a second availability system.
type ServiceInput struct {
	ID           string
	Name         string
	ProviderID   string
	ProviderName string
	ProviderDemo bool

	OriginStationID      string
	DestinationStationID string
	RouteID              string
	Category             string

	ReportedStatus    domain.ServiceStatus
	Availability      domain.Availability
	Freshness         string
	StatusUpdatedAt   *time.Time
	VehiclesAvailable int
	Capacity          *int
}

// IsStale reports whether the availability report is too old to trust.
func (s ServiceInput) IsStale() bool {
	return s.Freshness == domain.FreshnessStale || s.Freshness == domain.FreshnessNoData
}

// StatusChange is one historical service status report (from the audit log).
type StatusChange struct {
	ServiceID string
	Status    string
	At        time.Time
}

// RouteInput is an active route between two stations.
type RouteInput struct {
	ID                   string
	Name                 string
	OriginStationID      string
	DestinationStationID string
}

// Input is everything the engine reads in one deterministic evaluation.
type Input struct {
	Now time.Time

	Stations      []StationInput
	Services      []ServiceInput
	Routes        []RouteInput
	StatusChanges []StatusChange
	// Allocations is the existing managed-fleet allocation engine output. It
	// only ever considers vehicles in ROVA's fleet table - never independent
	// provider vehicles.
	Allocations []domain.Recommendation
}

// Candidate is an explainable recommendation produced by one evaluation.
type Candidate struct {
	Type            RecommendationType
	Priority        Priority
	Title           string
	Description     string
	SuggestedAction string

	StationID  string
	RouteID    string
	ProviderID string

	// DedupeKey is stable for the same issue on the same entity.
	DedupeKey       string
	Confidence      int
	ConfidenceLevel ConfidenceLevel
	Evidence        Evidence
	ExpiresIn       time.Duration
}

// Evidence is the frozen snapshot stored with a recommendation so its
// reasoning survives later changes to the underlying data. It deliberately
// contains aggregates only - never student names, emails or user IDs.
type Evidence struct {
	DataSources       []string `json:"dataSources"`
	Limitations       []string `json:"limitations,omitempty"`
	ConfidenceReasons []string `json:"confidenceReasons,omitempty"`

	QueueSize             int     `json:"queueSize,omitempty"`
	ReportedQueueSize     int     `json:"reportedQueueSize,omitempty"`
	ActiveCheckIns        int     `json:"activeCheckIns,omitempty"`
	QueueTrend            string  `json:"queueTrend,omitempty"`
	WaitMinutes           int     `json:"waitMinutes,omitempty"`
	WaitAvailable         bool    `json:"waitAvailable"`
	ArrivalsPerMinute     float64 `json:"arrivalsPerMinute,omitempty"`
	BoardingsLastHour     int     `json:"boardingsLastHour,omitempty"`
	AvailableVehicles     int     `json:"availableVehicles,omitempty"`
	AverageCapacity       int     `json:"averageCapacity,omitempty"`
	ManagedCapacity       int     `json:"managedCapacity,omitempty"`
	ObservationAgeMinutes int     `json:"observationAgeMinutes,omitempty"`
	ObservationFreshness  string  `json:"observationFreshness,omitempty"`
	ObservationSource     string  `json:"observationSource,omitempty"`
	ObservationVerified   bool    `json:"observationVerified,omitempty"`

	DonorStationID      string   `json:"donorStationId,omitempty"`
	DonorStationName    string   `json:"donorStationName,omitempty"`
	ReceiverWaitMinutes int      `json:"receiverWaitMinutes,omitempty"`
	DonorWaitMinutes    int      `json:"donorWaitMinutes,omitempty"`
	SuggestedVehicle    string   `json:"suggestedVehicleRegistration,omitempty"`
	ManagedFleetOnly    bool     `json:"managedFleetOnly,omitempty"`
	AllocationReason    string   `json:"allocationReason,omitempty"`
	Warnings            []string `json:"warnings,omitempty"`

	ServiceID              string     `json:"serviceId,omitempty"`
	ServiceName            string     `json:"serviceName,omitempty"`
	ProviderName           string     `json:"providerName,omitempty"`
	ProviderIsDemo         bool       `json:"providerIsDemo,omitempty"`
	ServiceAvailability    string     `json:"serviceAvailability,omitempty"`
	ServiceFreshness       string     `json:"serviceFreshness,omitempty"`
	ServiceStatusUpdatedAt *time.Time `json:"serviceStatusUpdatedAt,omitempty"`
	PreviousStatus         string     `json:"previousStatus,omitempty"`
	UnavailableReports     int        `json:"unavailableReports,omitempty"`

	StaleServices        int        `json:"staleServices,omitempty"`
	TotalServices        int        `json:"totalServices,omitempty"`
	MissingCapacity      int        `json:"missingCapacity,omitempty"`
	MissingStatus        int        `json:"missingStatus,omitempty"`
	OldestStatusUpdateAt *time.Time `json:"oldestStatusUpdateAt,omitempty"`

	RouteName              string `json:"routeName,omitempty"`
	OriginStationName      string `json:"originStationName,omitempty"`
	DestinationStationName string `json:"destinationStationName,omitempty"`
	OriginQueueSize        int    `json:"originQueueSize,omitempty"`
	DestinationQueueSize   int    `json:"destinationQueueSize,omitempty"`
	MatchingServices       int    `json:"matchingServices,omitempty"`
	AvailableServices      int    `json:"availableServices,omitempty"`
}

// ExistingRecommendation is the latest persisted history row for a dedupe key,
// used by the lifecycle decision.
type ExistingRecommendation struct {
	Status    Status
	Priority  Priority
	UpdatedAt time.Time
}

// ShouldRecreate decides whether a candidate may become a new OPEN row when the
// key has history. Dismissed/resolved issues stay quiet while the evidence is no
// worse; a genuinely escalated incident still creates a new row.
func ShouldRecreate(existing *ExistingRecommendation, cand Candidate, now time.Time, th Thresholds) bool {
	if existing == nil {
		return true
	}
	switch existing.Status {
	case StatusDismissed, StatusResolved:
		if now.Sub(existing.UpdatedAt) < th.DismissedCooldown && cand.Priority.Rank() <= existing.Priority.Rank() {
			return false
		}
	case StatusExpired:
		if now.Sub(existing.UpdatedAt) < th.ExpiredCooldown && cand.Priority.Rank() <= existing.Priority.Rank() {
			return false
		}
	}
	return true
}

// Recommendation is a persisted recommendation as returned by the API.
type Recommendation struct {
	ID                   string             `json:"id"`
	RecommendationType   RecommendationType `json:"recommendationType"`
	Priority             Priority           `json:"priority"`
	Title                string             `json:"title"`
	Description          string             `json:"description"`
	SuggestedAction      string             `json:"suggestedAction"`
	AffectedStationID    *string            `json:"affectedStationId,omitempty"`
	AffectedStationName  string             `json:"affectedStationName,omitempty"`
	AffectedRouteID      *string            `json:"affectedRouteId,omitempty"`
	AffectedRouteName    string             `json:"affectedRouteName,omitempty"`
	AffectedProviderID   *string            `json:"affectedProviderId,omitempty"`
	AffectedProviderName string             `json:"affectedProviderName,omitempty"`
	Evidence             Evidence           `json:"evidence"`
	Confidence           int                `json:"confidence"`
	ConfidenceLevel      ConfidenceLevel    `json:"confidenceLevel"`
	Status               Status             `json:"status"`
	GeneratedAt          time.Time          `json:"generatedAt"`
	UpdatedAt            time.Time          `json:"updatedAt"`
	ExpiresAt            *time.Time         `json:"expiresAt,omitempty"`
	ResolvedAt           *time.Time         `json:"resolvedAt,omitempty"`
	StatusNote           string             `json:"statusNote,omitempty"`
}

// Overview is the coordinator summary of the recommendation queue.
type Overview struct {
	Open                  int `json:"open"`
	Critical              int `json:"critical"`
	High                  int `json:"high"`
	Medium                int `json:"medium"`
	Low                   int `json:"low"`
	ProviderUpdates       int `json:"providerUpdates"`
	StationsUnderPressure int `json:"stationsUnderPressure"`
	AllocationReviews     int `json:"allocationReviews"`
}

// StationServiceSummary is one provider service touching a station.
type StationServiceSummary struct {
	ID                string              `json:"id"`
	Name              string              `json:"name"`
	ProviderName      string              `json:"providerName"`
	Category          string              `json:"category"`
	Availability      domain.Availability `json:"availability"`
	Freshness         string              `json:"freshness"`
	VehiclesAvailable int                 `json:"vehiclesAvailable"`
	Capacity          *int                `json:"capacity"`
	StatusUpdatedAt   *time.Time          `json:"statusUpdatedAt,omitempty"`
	Endpoint          string              `json:"endpoint"` // ORIGIN, DESTINATION or BOTH
}

// StationPressure is the live station assessment used by the coordinator.
type StationPressure struct {
	StationID   string `json:"stationId"`
	StationName string `json:"stationName"`

	QueueSize         int    `json:"queueSize"`
	ReportedQueueSize int    `json:"reportedQueueSize"`
	HasObservation    bool   `json:"hasObservation"`
	ActiveCheckIns    int    `json:"activeCheckIns"`
	Freshness         string `json:"freshness"`
	AgeMinutes        int    `json:"ageMinutes"`
	Activity          string `json:"activity"`

	Wait              domain.WaitEstimate `json:"waitEstimate"`
	ConfidenceLevel   string              `json:"confidenceLevel"`
	ConfidenceScore   int                 `json:"confidenceScore"`
	ConfidenceReasons []string            `json:"confidenceReasons"`

	AvailableManagedVehicles int     `json:"availableManagedVehicles"`
	AverageCapacity          int     `json:"averageCapacity"`
	ManagedCapacity          int     `json:"managedCapacity"`
	ArrivalsPerMinute        float64 `json:"arrivalsPerMinute"`
	BoardingsLastHour        int     `json:"boardingsLastHour"`

	Band        string                  `json:"band"`
	Limitations []string                `json:"limitations"`
	Services    []StationServiceSummary `json:"services"`
}
