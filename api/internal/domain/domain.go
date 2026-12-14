package domain

import "time"

// Role is an application role.
type Role string

const (
	RoleStudent     Role = "STUDENT"
	RoleOperator    Role = "OPERATOR"
	RoleCoordinator Role = "COORDINATOR"
	RoleAdmin       Role = "ADMIN"
)

// Valid reports whether r is a known role.
func (r Role) Valid() bool {
	switch r {
	case RoleStudent, RoleOperator, RoleCoordinator, RoleAdmin:
		return true
	}
	return false
}

// TicketStatus is the lifecycle state of a digital ticket.
type TicketStatus string

const (
	TicketActive    TicketStatus = "ACTIVE"
	TicketInUse     TicketStatus = "IN_USE"
	TicketRedeemed  TicketStatus = "REDEEMED"
	TicketCancelled TicketStatus = "CANCELLED"
	TicketExpired   TicketStatus = "EXPIRED"
)

// PaymentStatus is the lifecycle state of a payment.
type PaymentStatus string

const (
	PaymentPending    PaymentStatus = "PENDING"
	PaymentSuccessful PaymentStatus = "SUCCESSFUL"
	PaymentFailed     PaymentStatus = "FAILED"
	PaymentAbandoned  PaymentStatus = "ABANDONED"
)

// VehicleStatus is the operational state of a bus.
type VehicleStatus string

const (
	VehicleAtHome              VehicleStatus = "AT_HOME_STATION"
	VehicleBoarding            VehicleStatus = "BOARDING"
	VehicleFull                VehicleStatus = "FULL"
	VehicleInTransit           VehicleStatus = "IN_TRANSIT"
	VehicleTemporarilyDeployed VehicleStatus = "TEMPORARILY_DEPLOYED"
	VehicleReturningHome       VehicleStatus = "RETURNING_HOME"
	VehicleOutOfService        VehicleStatus = "OUT_OF_SERVICE"
)

// DeploymentStatus is the lifecycle state of a temporary bus deployment.
type DeploymentStatus string

const (
	DeploymentProposed   DeploymentStatus = "PROPOSED"
	DeploymentApproved   DeploymentStatus = "APPROVED"
	DeploymentDispatched DeploymentStatus = "DISPATCHED"
	DeploymentServing    DeploymentStatus = "SERVING"
	DeploymentReturning  DeploymentStatus = "RETURNING"
	DeploymentCompleted  DeploymentStatus = "COMPLETED"
	DeploymentRejected   DeploymentStatus = "REJECTED"
	DeploymentCancelled  DeploymentStatus = "CANCELLED"
)

// ValidationType is boarding or drop-off.
type ValidationType string

const (
	ValidationBoarding ValidationType = "BOARDING"
	ValidationDropoff  ValidationType = "DROPOFF"
)

// QueueSource identifies who reported a queue observation.
type QueueSource string

const (
	SourceStudent     QueueSource = "STUDENT"
	SourceOperator    QueueSource = "OPERATOR"
	SourceCoordinator QueueSource = "COORDINATOR"
	SourceAdmin       QueueSource = "ADMIN"
)

// User is an application account.
type User struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Email        string    `json:"email"`
	Role         Role      `json:"role"`
	StudentID    string    `json:"studentId,omitempty"`
	ProviderID   string    `json:"providerId,omitempty"`
	PasswordHash string    `json:"-"`
	CreatedAt    time.Time `json:"createdAt"`
}

// Station is a boarding/drop-off point.
type Station struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Code        string    `json:"code"`
	Description string    `json:"description"`
	Active      bool      `json:"active"`
	CreatedAt   time.Time `json:"createdAt"`
}

// Vehicle is a bus.
type Vehicle struct {
	ID                 string        `json:"id"`
	RegistrationNumber string        `json:"registrationNumber"`
	Capacity           int           `json:"capacity"`
	HomeStationID      string        `json:"homeStationId"`
	HomeStationName    string        `json:"homeStationName,omitempty"`
	CurrentStationID   string        `json:"currentStationId"`
	CurrentStationName string        `json:"currentStationName,omitempty"`
	Status             VehicleStatus `json:"status"`
	ActiveDeploymentID string        `json:"activeDeploymentId,omitempty"`
	LastActivityAt     *time.Time    `json:"lastActivityAt,omitempty"`
	CreatedAt          time.Time     `json:"createdAt"`
}

// TicketPrice is a purchasable transport entitlement definition.
type TicketPrice struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	AmountKobo  int64     `json:"amountKobo"`
	Currency    string    `json:"currency"`
	Active      bool      `json:"active"`
	CreatedAt   time.Time `json:"createdAt"`
}

// Payment is a payment attempt tied to a ticket price.
type Payment struct {
	ID                string        `json:"id"`
	Reference         string        `json:"reference"`
	UserID            string        `json:"userId"`
	TicketPriceID     string        `json:"ticketPriceId"`
	AmountKobo        int64         `json:"amountKobo"`
	Currency          string        `json:"currency"`
	Status            PaymentStatus `json:"status"`
	Provider          string        `json:"provider"`
	ProviderReference string        `json:"providerReference,omitempty"`
	CreatedAt         time.Time     `json:"createdAt"`
	UpdatedAt         time.Time     `json:"updatedAt"`
}

// Ticket is an issued digital entitlement.
type Ticket struct {
	ID            string       `json:"id"`
	TicketCode    string       `json:"ticketCode"`
	UserID        string       `json:"userId"`
	TicketPriceID string       `json:"ticketPriceId"`
	PaymentID     string       `json:"paymentId"`
	PriceKobo     int64        `json:"priceKobo"`
	Currency      string       `json:"currency"`
	Status        TicketStatus `json:"status"`
	QRToken       string       `json:"qrToken"`
	TicketType    string       `json:"ticketType,omitempty"`
	IssuedAt      time.Time    `json:"issuedAt"`
	ExpiresAt     *time.Time   `json:"expiresAt"`
	RedeemedAt    *time.Time   `json:"redeemedAt,omitempty"`
	CreatedAt     time.Time    `json:"createdAt"`
}

// QueueObservation is a manually reported queue condition.
type QueueObservation struct {
	ID                 string      `json:"id"`
	StationID          string      `json:"stationId"`
	StationName        string      `json:"stationName,omitempty"`
	QueueSize          int         `json:"queueSize"`
	Source             QueueSource `json:"source"`
	ReporterID         string      `json:"reporterId,omitempty"`
	VerificationStatus string      `json:"verificationStatus"`
	Notes              string      `json:"notes,omitempty"`
	ObservedAt         time.Time   `json:"observedAt"`
	CreatedAt          time.Time   `json:"createdAt"`
	// Derived, not stored:
	Freshness  string `json:"freshness,omitempty"`
	AgeMinutes int    `json:"ageMinutes"`
	IsDemo     bool   `json:"isDemo"`
}

type QueueParticipant struct {
	CheckInID         string    `json:"checkInId,omitempty"`
	EstimatedPosition int       `json:"estimatedPosition"`
	JoinedAt          time.Time `json:"joinedAt,omitempty"`
	IsCurrentUser     bool      `json:"isCurrentUser"`
	// UserID identifies the participant internally; it is never serialized.
	UserID string `json:"-"`
}

type QueueLive struct {
	SessionID          string             `json:"sessionId"`
	StationID          string             `json:"stationId"`
	StationName        string             `json:"stationName"`
	EstimatedQueueSize int                `json:"estimatedQueueSize"`
	QueueLengthMinM    float64            `json:"queueLengthMinMetres"`
	QueueLengthMaxM    float64            `json:"queueLengthMaxMetres"`
	SpacingMetres      float64            `json:"spacingMetres"`
	SpacingCalibrated  bool               `json:"spacingCalibrated"`
	BoardingsLastHour  int                `json:"boardingsLastHour"`
	Activity           string             `json:"activity"`
	Freshness          string             `json:"freshness"`
	AgeMinutes         int                `json:"ageMinutes"`
	Confidence         string             `json:"confidence"`
	ConfidenceScore    int                `json:"confidenceScore"`
	ConfidenceReasons  []string           `json:"confidenceReasons"`
	Wait               WaitEstimate       `json:"waitEstimate"`
	Participants       []QueueParticipant `json:"participants"`
	LastUpdatedAt      time.Time          `json:"lastUpdatedAt"`
}

type QueueMe struct {
	Active              bool       `json:"active"`
	CheckInID           string     `json:"checkInId,omitempty"`
	SessionID           string     `json:"sessionId,omitempty"`
	EstimatedPosition   int        `json:"estimatedPosition,omitempty"`
	PeopleAhead         int        `json:"peopleAhead,omitempty"`
	DistanceMinM        float64    `json:"distanceMinMetres"`
	DistanceMaxM        float64    `json:"distanceMaxMetres"`
	SpacingMetres       float64    `json:"spacingMetres,omitempty"`
	JoinedAt            time.Time  `json:"joinedAt,omitempty"`
	ExpiresAt           time.Time  `json:"expiresAt,omitempty"`
	PositionCorrectedAt *time.Time `json:"positionCorrectedAt,omitempty"`
	Status              string     `json:"status,omitempty"`
}

// QueueHistoryEntry is a past queue check-in, kept so students can revisit and
// share the queue they just left, boarded or let expire.
type QueueHistoryEntry struct {
	CheckInID   string    `json:"checkInId"`
	SessionID   string    `json:"sessionId"`
	StationID   string    `json:"stationId"`
	StationName string    `json:"stationName"`
	Status      string    `json:"status"`
	Position    int       `json:"position"`
	QueueSize   int       `json:"queueSize"`
	JoinedAt    time.Time `json:"joinedAt"`
	EndedAt     time.Time `json:"endedAt"`
}

// Deployment is a temporary transfer of a bus between stations.
type Deployment struct {
	ID            string           `json:"id"`
	VehicleID     string           `json:"vehicleId"`
	VehicleReg    string           `json:"vehicleRegistration,omitempty"`
	FromStationID string           `json:"fromStationId"`
	FromName      string           `json:"fromStationName,omitempty"`
	ToStationID   string           `json:"toStationId"`
	ToName        string           `json:"toStationName,omitempty"`
	Status        DeploymentStatus `json:"status"`
	Reason        string           `json:"reason"`
	ProposedBy    string           `json:"proposedBy"`
	ApprovedBy    string           `json:"approvedBy,omitempty"`
	DispatchedAt  *time.Time       `json:"dispatchedAt,omitempty"`
	ArrivedAt     *time.Time       `json:"arrivedAt,omitempty"`
	ReturningAt   *time.Time       `json:"returningAt,omitempty"`
	CompletedAt   *time.Time       `json:"completedAt,omitempty"`
	CreatedAt     time.Time        `json:"createdAt"`
	UpdatedAt     time.Time        `json:"updatedAt"`
}

// Validation is a recorded boarding or drop-off event.
type Validation struct {
	ID         string         `json:"id"`
	TicketID   string         `json:"ticketId"`
	TicketCode string         `json:"ticketCode,omitempty"`
	OperatorID string         `json:"operatorId"`
	VehicleID  string         `json:"vehicleId"`
	StationID  string         `json:"stationId"`
	Type       ValidationType `json:"type"`
	Result     string         `json:"result"`
	Reason     string         `json:"reason,omitempty"`
	CreatedAt  time.Time      `json:"createdAt"`
}
