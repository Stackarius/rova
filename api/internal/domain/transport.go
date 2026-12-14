package domain

import "time"

// TransportCategory is the kind of transport a provider runs. The first three
// match how OAU students actually describe options on the ground.
type TransportCategory string

const (
	CategoryCampusBus TransportCategory = "CAMPUS_BUS"
	CategoryTownGboro TransportCategory = "TOWN_GBORO"
	CategoryCab       TransportCategory = "CAB"
	CategoryKeke      TransportCategory = "KEKE"
	CategoryOther     TransportCategory = "OTHER"
)

// Valid reports whether c is a known category.
func (c TransportCategory) Valid() bool {
	switch c {
	case CategoryCampusBus, CategoryTownGboro, CategoryCab, CategoryKeke, CategoryOther:
		return true
	}
	return false
}

// Label is the human-readable name shown in the product.
func (c TransportCategory) Label() string {
	switch c {
	case CategoryCampusBus:
		return "Campus bus"
	case CategoryTownGboro:
		return "Town-Gboro"
	case CategoryCab:
		return "Cab"
	case CategoryKeke:
		return "Keke"
	case CategoryOther:
		return "Other"
	}
	return string(c)
}

// ServiceStatus is what a provider reports about a service.
type ServiceStatus string

const (
	ServiceAvailable   ServiceStatus = "AVAILABLE"
	ServiceLimited     ServiceStatus = "LIMITED"
	ServiceUnavailable ServiceStatus = "UNAVAILABLE"
)

// Valid reports whether s is a known reported status.
func (s ServiceStatus) Valid() bool {
	switch s {
	case ServiceAvailable, ServiceLimited, ServiceUnavailable:
		return true
	}
	return false
}

// Availability is the derived, freshness-aware state shown to students.
type Availability string

const (
	AvailabilityAvailable   Availability = "AVAILABLE"
	AvailabilityLimited     Availability = "LIMITED"
	AvailabilityUnavailable Availability = "UNAVAILABLE"
	AvailabilityUnknown     Availability = "UNKNOWN"
)

// Freshness buckets for a status report. A transport status ages faster than a
// queue observation because vehicles move: after an hour it is not trustworthy.
const (
	FreshnessRecent = "RECENT"
	FreshnessAging  = "AGING"
	FreshnessStale  = "STALE"
	FreshnessNoData = "NO_DATA"

	TransportStatusRecentAfter = 15 * time.Minute
	TransportStatusAgingAfter  = 60 * time.Minute
)

// TransportFreshness classifies how old a status report is.
func TransportFreshness(updatedAt *time.Time, now time.Time) string {
	if updatedAt == nil || updatedAt.IsZero() {
		return FreshnessNoData
	}
	age := now.Sub(*updatedAt)
	if age < 0 {
		age = 0
	}
	switch {
	case age <= TransportStatusRecentAfter:
		return FreshnessRecent
	case age <= TransportStatusAgingAfter:
		return FreshnessAging
	default:
		return FreshnessStale
	}
}

// DeriveAvailability combines the provider's report, the reported vehicle count
// and the report age. Stale or missing reports never claim a service is
// available; they return UNKNOWN so the UI can say "status may be out of date".
func DeriveAvailability(
	active bool,
	reported ServiceStatus,
	vehiclesAvailable int,
	updatedAt *time.Time,
	now time.Time,
) (Availability, string) {
	freshness := TransportFreshness(updatedAt, now)
	if !active {
		return AvailabilityUnavailable, freshness
	}
	if freshness == FreshnessStale || freshness == FreshnessNoData {
		return AvailabilityUnknown, freshness
	}
	if vehiclesAvailable < 0 {
		vehiclesAvailable = 0
	}
	if reported == ServiceUnavailable || vehiclesAvailable == 0 {
		return AvailabilityUnavailable, freshness
	}
	if reported == ServiceLimited || vehiclesAvailable < 2 {
		return AvailabilityLimited, freshness
	}
	return AvailabilityAvailable, freshness
}

// TransportProvider is a participating transport operator or cooperative.
type TransportProvider struct {
	ID           string              `json:"id"`
	Name         string              `json:"name"`
	Slug         string              `json:"slug"`
	Description  string              `json:"description"`
	ContactPhone string              `json:"contactPhone"`
	Active       bool                `json:"active"`
	IsDemo       bool                `json:"isDemo"`
	ServiceCount int                 `json:"serviceCount"`
	Categories   []TransportCategory `json:"categories"`
	CreatedAt    time.Time           `json:"createdAt"`
	UpdatedAt    time.Time           `json:"updatedAt"`
}

// TransportService is one boarding point -> destination option run by a
// provider. Fare is only exposed when it has been verified.
type TransportService struct {
	ID                     string            `json:"id"`
	ProviderID             string            `json:"providerId"`
	ProviderName           string            `json:"providerName"`
	ProviderDescription    string            `json:"providerDescription,omitempty"`
	ProviderIsDemo         bool              `json:"providerIsDemo"`
	Name                   string            `json:"name"`
	Category               TransportCategory `json:"category"`
	OriginStationID        string            `json:"originStationId"`
	OriginStationName      string            `json:"originStationName,omitempty"`
	DestinationStationID   string            `json:"destinationStationId"`
	DestinationStationName string            `json:"destinationStationName,omitempty"`
	RouteID                string            `json:"routeId,omitempty"`
	FareKobo               *int64            `json:"fareKobo"`
	FareVerified           bool              `json:"fareVerified"`
	Capacity               *int              `json:"capacity"`
	VehiclesAvailable      int               `json:"vehiclesAvailable"`
	ServiceStatus          ServiceStatus     `json:"reportedStatus"`
	Availability           Availability      `json:"availability"`
	StatusNote             string            `json:"statusNote"`
	StatusUpdatedAt        *time.Time        `json:"statusUpdatedAt"`
	Freshness              string            `json:"freshness"`
	Active                 bool              `json:"active"`
	CreatedAt              time.Time         `json:"createdAt"`
	UpdatedAt              time.Time         `json:"updatedAt"`
}
