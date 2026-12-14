export type Role = "STUDENT" | "OPERATOR" | "COORDINATOR" | "ADMIN";

export type TicketStatus = "ACTIVE" | "IN_USE" | "REDEEMED" | "CANCELLED" | "EXPIRED";
export type PaymentStatus = "PENDING" | "SUCCESSFUL" | "FAILED" | "ABANDONED";
export type VehicleStatus =
  | "AT_HOME_STATION"
  | "BOARDING"
  | "FULL"
  | "IN_TRANSIT"
  | "TEMPORARILY_DEPLOYED"
  | "RETURNING_HOME"
  | "OUT_OF_SERVICE";
export type DeploymentStatus =
  | "PROPOSED"
  | "APPROVED"
  | "DISPATCHED"
  | "SERVING"
  | "RETURNING"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";
export type ValidationType = "BOARDING" | "DROPOFF";
export type Freshness = "RECENT" | "AGING" | "STALE" | "NO_DATA";

export type TransportCategory = "CAMPUS_BUS" | "TOWN_GBORO" | "CAB" | "KEKE" | "OTHER";
export type TransportAvailability = "AVAILABLE" | "LIMITED" | "UNAVAILABLE" | "UNKNOWN";
export type TransportServiceStatus = "AVAILABLE" | "LIMITED" | "UNAVAILABLE";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  studentId?: string;
  createdAt: string;
}

export interface Station {
  id: string;
  name: string;
  code: string;
  description: string;
  active: boolean;
  createdAt: string;
}

export interface Route {
  id: string;
  name: string;
  originStationId: string;
  originStationName?: string;
  destinationStationId: string;
  destinationStationName?: string;
  active: boolean;
  createdAt: string;
}

export interface OperatorAssignment {
  vehicleId: string;
  stationId: string;
  vehicleLabel: string;
  stationName: string;
  updatedAt: string;
}

export interface TicketPrice {
  id: string;
  name: string;
  description: string;
  amountKobo: number;
  currency: string;
  active: boolean;
  createdAt: string;
}

export interface Payment {
  id: string;
  reference: string;
  userId: string;
  ticketPriceId: string;
  amountKobo: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  providerReference?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Ticket {
  id: string;
  ticketCode: string;
  userId: string;
  ticketPriceId: string;
  paymentId: string;
  priceKobo: number;
  currency: string;
  status: TicketStatus;
  qrToken: string;
  ticketType?: string;
  issuedAt: string;
  expiresAt: string | null;
  redeemedAt?: string | null;
  createdAt: string;
}

export interface CheckoutInfo {
  providerReference?: string;
  checkoutUrl?: string;
  isMock: boolean;
  fields?: Record<string, string>;
}

export interface QueueObservation {
  id: string;
  stationId: string;
  stationName?: string;
  queueSize: number;
  source: Role;
  reporterId?: string;
  verificationStatus: string;
  notes?: string;
  observedAt: string;
  createdAt: string;
  freshness: Freshness;
  ageMinutes: number;
  isDemo: boolean;
}

export interface WaitEstimate {
  available: boolean;
  minMinutes: number;
  maxMinutes: number;
  pointMinutes: number;
  throughputPerHour: number;
  basis: string;
  confidence: string;
  insufficientData: boolean;
}

export interface StationDemand {
  stationId: string;
  stationName: string;
  queueSize: number;
  ageMinutes: number;
  hasObservation: boolean;
  availableBuses: number;
  avgCapacity: number;
  freshness: Freshness;
  waitEstimate: WaitEstimate;
}

export interface QueueParticipant {
  checkInId?: string;
  estimatedPosition: number;
  joinedAt?: string;
  isCurrentUser: boolean;
}

export interface QueueLive {
  sessionId: string;
  stationId: string;
  stationName: string;
  estimatedQueueSize: number;
  queueLengthMinMetres: number;
  queueLengthMaxMetres: number;
  spacingMetres: number;
  spacingCalibrated: boolean;
  boardingsLastHour: number;
  activity: "GROWING" | "STABLE" | "SHRINKING";
  freshness: Freshness;
  ageMinutes: number;
  confidence: "LOW" | "MEDIUM" | "HIGH";
  confidenceScore: number;
  confidenceReasons: string[];
  waitEstimate: WaitEstimate;
  participants: QueueParticipant[];
  lastUpdatedAt: string;
}

export interface QueueMe {
  active: boolean;
  checkInId?: string;
  sessionId?: string;
  estimatedPosition?: number;
  peopleAhead?: number;
  distanceMinMetres?: number;
  distanceMaxMetres?: number;
  spacingMetres?: number;
  joinedAt?: string;
  expiresAt?: string;
  positionCorrectedAt?: string;
  status?: string;
}

export interface QueueHistoryEntry {
  checkInId: string;
  sessionId: string;
  stationId: string;
  stationName: string;
  status: "LEFT" | "BOARDED" | "EXPIRED" | string;
  position: number;
  queueSize: number;
  joinedAt: string;
  endedAt: string;
}

export interface Vehicle {
  id: string;
  registrationNumber: string;
  capacity: number;
  homeStationId: string;
  homeStationName?: string;
  currentStationId: string;
  currentStationName?: string;
  status: VehicleStatus;
  activeDeploymentId?: string;
  lastActivityAt?: string | null;
  createdAt: string;
}

export interface Deployment {
  id: string;
  vehicleId: string;
  vehicleRegistration?: string;
  fromStationId: string;
  fromStationName?: string;
  toStationId: string;
  toStationName?: string;
  status: DeploymentStatus;
  reason: string;
  proposedBy: string;
  approvedBy?: string;
  dispatchedAt?: string | null;
  arrivedAt?: string | null;
  returningAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Recommendation {
  id: string;
  fromStationId: string;
  fromStationName: string;
  toStationId: string;
  toStationName: string;
  suggestedVehicleId?: string;
  suggestedVehicleRegistration?: string;
  reason: string;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  warnings: string[];
  receiverWaitMin: number;
  donorWaitMin: number;
  demandScore: number;
}

export interface ValidationRecord {
  id: string;
  ticketId: string;
  ticketCode?: string;
  operatorId: string;
  vehicleId: string;
  stationId: string;
  type: ValidationType;
  result: string;
  reason?: string;
  createdAt: string;
}

export interface ValidationResponse {
  result: {
    result: string;
    message: string;
    ticketCode?: string;
    ticketStatus?: string;
    ticketType?: string;
    studentName?: string;
  };
}

export interface AuditLog {
  id: string;
  actorId?: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type WalletStatus = "ACTIVE" | "FROZEN" | "CLOSED";
export type WalletTransactionType = "FUNDING" | "TICKET_PURCHASE" | "REFUND" | "ADJUSTMENT";
export type WalletDirection = "CREDIT" | "DEBIT";
export type WalletTransactionStatus = "PENDING" | "SUCCESSFUL" | "FAILED" | "REVERSED";

export interface Wallet {
  id: string;
  userId: string;
  currency: string;
  status: WalletStatus;
  balanceKobo: number;
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  walletId: string;
  reference: string;
  type: WalletTransactionType;
  direction: WalletDirection;
  amountKobo: number;
  currency: string;
  status: WalletTransactionStatus;
  description: string;
  provider?: string;
  providerReference?: string;
  relatedTicketId?: string;
  relatedTransactionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  priority: "LOW" | "NORMAL" | "HIGH" | "CRITICAL";
  readAt?: string;
  createdAt: string;
}

export interface TransportProvider {
  id: string;
  name: string;
  slug: string;
  description: string;
  contactPhone: string;
  active: boolean;
  isDemo: boolean;
  serviceCount: number;
  categories: TransportCategory[];
  createdAt: string;
  updatedAt: string;
}

export interface TransportService {
  id: string;
  providerId: string;
  providerName: string;
  providerDescription?: string;
  providerIsDemo: boolean;
  name: string;
  category: TransportCategory;
  originStationId: string;
  originStationName?: string;
  destinationStationId: string;
  destinationStationName?: string;
  routeId?: string;
  fareKobo: number | null;
  fareVerified: boolean;
  capacity: number | null;
  vehiclesAvailable: number;
  reportedStatus: TransportServiceStatus;
  availability: TransportAvailability;
  statusNote: string;
  statusUpdatedAt: string | null;
  freshness: Freshness;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderProfile {
  provider: TransportProvider | null;
  providers: TransportProvider[];
  canManageAll: boolean;
}

export type CoordinationType =
  | "INCREASE_CAPACITY"
  | "REVIEW_VEHICLE_ALLOCATION"
  | "INVESTIGATE_SERVICE_DISRUPTION"
  | "REVIEW_ROUTE_COVERAGE"
  | "REQUEST_PROVIDER_UPDATE";
export type CoordinationPriority = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
export type CoordinationStatus = "OPEN" | "DISMISSED" | "RESOLVED" | "EXPIRED";
export type CoordinationConfidence = "HIGH" | "MEDIUM" | "LOW";

export interface CoordinationEvidence {
  dataSources?: string[];
  limitations?: string[];
  confidenceReasons?: string[];
  queueSize?: number;
  reportedQueueSize?: number;
  activeCheckIns?: number;
  queueTrend?: string;
  waitMinutes?: number;
  waitAvailable?: boolean;
  arrivalsPerMinute?: number;
  boardingsLastHour?: number;
  availableVehicles?: number;
  averageCapacity?: number;
  managedCapacity?: number;
  observationAgeMinutes?: number;
  observationFreshness?: string;
  observationSource?: string;
  observationVerified?: boolean;
  donorStationName?: string;
  receiverWaitMinutes?: number;
  donorWaitMinutes?: number;
  suggestedVehicleRegistration?: string;
  managedFleetOnly?: boolean;
  allocationReason?: string;
  warnings?: string[];
  serviceName?: string;
  providerName?: string;
  providerIsDemo?: boolean;
  serviceAvailability?: string;
  serviceFreshness?: string;
  serviceStatusUpdatedAt?: string;
  previousStatus?: string;
  unavailableReports?: number;
  staleServices?: number;
  totalServices?: number;
  missingCapacity?: number;
  missingStatus?: number;
  oldestStatusUpdateAt?: string;
  routeName?: string;
  originQueueSize?: number;
  destinationQueueSize?: number;
  matchingServices?: number;
  availableServices?: number;
}

export interface CoordinationRecommendation {
  id: string;
  recommendationType: CoordinationType;
  priority: CoordinationPriority;
  title: string;
  description: string;
  suggestedAction: string;
  affectedStationId?: string;
  affectedStationName?: string;
  affectedRouteId?: string;
  affectedRouteName?: string;
  affectedProviderId?: string;
  affectedProviderName?: string;
  evidence: CoordinationEvidence;
  confidence: number;
  confidenceLevel: CoordinationConfidence;
  status: CoordinationStatus;
  generatedAt: string;
  updatedAt: string;
  expiresAt?: string;
  resolvedAt?: string;
  statusNote?: string;
}

export interface CoordinationOverviewCounts {
  open: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  providerUpdates: number;
  stationsUnderPressure: number;
  allocationReviews: number;
}

export interface StationServiceSummary {
  id: string;
  name: string;
  providerName: string;
  category: TransportCategory;
  availability: TransportAvailability;
  freshness: Freshness;
  vehiclesAvailable: number;
  capacity: number | null;
  statusUpdatedAt?: string;
  endpoint: "ORIGIN" | "DESTINATION" | "BOTH";
}

export interface StationPressure {
  stationId: string;
  stationName: string;
  queueSize: number;
  reportedQueueSize: number;
  hasObservation: boolean;
  activeCheckIns: number;
  freshness: Freshness;
  ageMinutes: number;
  activity: "GROWING" | "STABLE" | "SHRINKING";
  waitEstimate: WaitEstimate;
  confidenceLevel: CoordinationConfidence;
  confidenceScore: number;
  confidenceReasons: string[];
  availableManagedVehicles: number;
  averageCapacity: number;
  managedCapacity: number;
  arrivalsPerMinute: number;
  boardingsLastHour: number;
  band: "LOW" | "MODERATE" | "HIGH" | "CRITICAL";
  limitations: string[];
  services: StationServiceSummary[];
}
