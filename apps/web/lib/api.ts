import { getToken } from "./token";
import type {
  AuditLog,
  CheckoutInfo,
  Deployment,
  OperatorAssignment,
  Payment,
  QueueObservation,
  QueueLive,
  QueueMe,
  QueueHistoryEntry,
  Recommendation,
  Route,
  Station,
  StationDemand,
  Ticket,
  TicketPrice,
  User,
  ValidationRecord,
  ValidationResponse,
  Vehicle,
  VehicleStatus,
  Role,
  Wallet,
  WalletTransaction,
  AppNotification,
  ProviderProfile,
  TransportCategory,
  TransportProvider,
  TransportService,
  TransportServiceStatus,
  CoordinationRecommendation,
  CoordinationOverviewCounts,
  StationPressure
} from "./types";

// Default to same-origin requests. The Next.js server proxies /api to the Go API
// (see next.config.mjs), so the app works from localhost, a LAN IP, or a phone
// without hard-coding a host. Set NEXT_PUBLIC_API_BASE_URL to call the API directly.
const configuredBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
export const API_BASE = configuredBase ? configuredBase.replace(/\/$/, "") : "";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(message: string, status: number, code = "ERROR", details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  auth?: boolean;
}

// Short-lived GET cache: keeps screens stable while navigating and collapses
// duplicate requests. Any mutation clears it so fresh data follows an action.
const CACHE_TTL_MS = 15_000;
type CacheEntry = { at: number; data: unknown };
const getCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();

export function invalidateApiCache() {
  getCache.clear();
  inFlight.clear();
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method || "GET";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  let token = "";
  if (opts.auth !== false) {
    token = getToken() ?? "";
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  // The token is part of the key so cached data never crosses accounts.
  const cacheKey = `${method} ${path} ${token}`;
  if (method === "GET") {
    const hit = getCache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data as T;
    const pending = inFlight.get(cacheKey);
    if (pending) return pending as Promise<T>;
  } else {
    invalidateApiCache();
  }

  const run = requestUncached<T>(path, method, headers, opts);
  if (method !== "GET") return run;

  inFlight.set(cacheKey, run as Promise<unknown>);
  try {
    const data = await run;
    getCache.set(cacheKey, { at: Date.now(), data });
    return data;
  } finally {
    inFlight.delete(cacheKey);
  }
}

async function requestUncached<T>(
  path: string,
  method: string,
  headers: Record<string, string>,
  opts: RequestOptions
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store"
    });
  } catch {
    throw new ApiError(
      "Cannot reach the ROVA server. Check your connection and try again.",
      0,
      "NETWORK"
    );
  }

  const text = await res.text();
  let data: any = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(
      err.message || `Request failed (${res.status})`,
      res.status,
      err.code || "ERROR",
      err.details
    );
  }
  return data as T;
}

export const api = {
  auth: {
    register: (body: { name: string; email: string; password: string; studentId?: string }) =>
      request<{ token: string; expiresAt: string; user: User }>("/api/v1/auth/register", {
        method: "POST",
        body,
        auth: false
      }),
    login: (body: { email: string; password: string }) =>
      request<{ token: string; expiresAt: string; user: User }>("/api/v1/auth/login", {
        method: "POST",
        body,
        auth: false
      }),
    me: () => request<{ user: User }>("/api/v1/auth/me"),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ changed: boolean }>("/api/v1/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword }
      }),
    passcodeStatus: () =>
      request<{ set: boolean; updatedAt?: string; lockedUntil?: string }>(
        "/api/v1/auth/transaction-passcode"
      ),
    setPasscode: (body: { newPasscode: string; currentPasscode?: string; password?: string }) =>
      request<{ set: boolean }>("/api/v1/auth/transaction-passcode", {
        method: "POST",
        body
      })
  },
  ticketPrices: {
    list: (includeInactive = false) =>
      request<{ ticketPrices: TicketPrice[] }>(
        `/api/v1/ticket-prices${includeInactive ? "?includeInactive=true" : ""}`
      )
  },
  tickets: {
    list: (limit = 50) => request<{ tickets: Ticket[] }>(`/api/v1/tickets?limit=${limit}`),
    get: (id: string) => request<{ ticket: Ticket }>(`/api/v1/tickets/${id}`)
  },
  payments: {
    initialize: (ticketPriceId: string, passcode: string) =>
      request<{ payment: Payment; checkout: CheckoutInfo; checkoutUrl: string }>(
        "/api/v1/payments/initialize",
        { method: "POST", body: { ticketPriceId, passcode } }
      ),
    verify: (reference: string) =>
      request<{ payment: Payment; ticket: Ticket | null; mock: boolean }>(
        `/api/v1/payments/${encodeURIComponent(reference)}/verify`
      ),
    mockConfirm: (reference: string) =>
      request<{ payment: Payment; ticket: Ticket; mock: boolean }>(
        `/api/v1/payments/${encodeURIComponent(reference)}/mock-confirm`,
        { method: "POST", body: {} }
      ),
    cancelTicket: (id: string) =>
      request<{ ticket: Ticket; refund?: WalletTransaction }>(`/api/v1/tickets/${id}/cancel`, {
        method: "POST",
        body: {}
      })
  },
  wallet: {
    get: () =>
      request<{
        wallet: Wallet;
        recentTransactions: WalletTransaction[];
        limits: { minFundingKobo: number; maxFundingKobo: number };
      }>("/api/v1/wallet"),
    transactions: (params?: { limit?: number; offset?: number }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set("limit", String(params.limit));
      if (params?.offset) q.set("offset", String(params.offset));
      const qs = q.toString();
      return request<{
        transactions: WalletTransaction[];
        wallet: Wallet;
        limit: number;
        offset: number;
        hasMore: boolean;
      }>(`/api/v1/wallet/transactions${qs ? `?${qs}` : ""}`);
    },
    transaction: (id: string) =>
      request<{ transaction: WalletTransaction; ticketCode?: string }>(
        `/api/v1/wallet/transactions/${id}`
      ),
    fund: (amountKobo: number, passcode: string) =>
      request<{ transaction: WalletTransaction; checkoutUrl: string; isMock: boolean }>(
        "/api/v1/wallet/fund",
        { method: "POST", body: { amountKobo, passcode } }
      ),
    verifyFunding: (reference: string) =>
      request<{ transaction: WalletTransaction; providerStatus: string; mock: boolean }>(
        "/api/v1/wallet/verify-funding",
        { method: "POST", body: { reference } }
      ),
    mockConfirmFunding: (reference: string) =>
      request<{ transaction: WalletTransaction; mock: boolean }>(
        "/api/v1/wallet/mock-confirm-funding",
        { method: "POST", body: { reference } }
      ),
    purchaseTicket: (ticketPriceId: string, idempotencyKey: string, passcode: string) =>
      request<{
        transaction: WalletTransaction;
        ticket: Ticket;
        wallet: Wallet;
        replayed?: boolean;
      }>("/api/v1/wallet/ticket-purchase", {
        method: "POST",
        body: { ticketPriceId, idempotencyKey, passcode }
      })
  },
  stations: {
    list: () => request<{ stations: Station[] }>("/api/v1/stations")
  },  routes: {
    list: () => request<{ routes: Route[] }>("/api/v1/routes")
  },
  transport: {
    services: (params?: {
      originStationId?: string;
      destinationStationId?: string;
      category?: TransportCategory | "";
      providerId?: string;
    }) => {
      const q = new URLSearchParams();
      if (params?.originStationId) q.set("originStationId", params.originStationId);
      if (params?.destinationStationId) q.set("destinationStationId", params.destinationStationId);
      if (params?.category) q.set("category", params.category);
      if (params?.providerId) q.set("providerId", params.providerId);
      const qs = q.toString();
      return request<{ services: TransportService[]; generatedAt: string }>(
        `/api/v1/transport/services${qs ? `?${qs}` : ""}`
      );
    },
    providers: () => request<{ providers: TransportProvider[] }>("/api/v1/transport/providers")
  },
  provider: {
    profile: () => request<ProviderProfile>("/api/v1/provider/profile"),
    createProvider: (body: { name: string; description?: string; contactPhone?: string }) =>
      request<{ provider: TransportProvider }>("/api/v1/provider/providers", { method: "POST", body }),
    updateProvider: (
      id: string,
      body: { name?: string; description?: string; contactPhone?: string; active?: boolean }
    ) =>
      request<{ provider: TransportProvider }>(`/api/v1/provider/providers/${id}`, {
        method: "PATCH",
        body
      }),
    services: () => request<{ services: TransportService[] }>("/api/v1/provider/services"),
    createService: (body: {
      providerId?: string;
      name: string;
      category: TransportCategory;
      originStationId: string;
      destinationStationId: string;
      routeId?: string;
      fareKobo?: number;
      capacity?: number;
    }) => request<{ service: TransportService }>("/api/v1/provider/services", { method: "POST", body }),
    updateService: (
      id: string,
      body: {
        name?: string;
        category?: TransportCategory;
        originStationId?: string;
        destinationStationId?: string;
        routeId?: string;
        fareKobo?: number;
        clearFare?: boolean;
        capacity?: number;
        active?: boolean;
        fareVerified?: boolean;
      }
    ) => request<{ service: TransportService }>(`/api/v1/provider/services/${id}`, { method: "PATCH", body }),
    updateStatus: (
      id: string,
      body: { vehiclesAvailable?: number; serviceStatus?: TransportServiceStatus; capacity?: number; statusNote?: string }
    ) =>
      request<{ service: TransportService }>(`/api/v1/provider/services/${id}/status`, {
        method: "PATCH",
        body
      })
  },
  operator: {
    getAssignment: () =>
      request<{ assignment: OperatorAssignment | null }>("/api/v1/operator/assignment"),
    assign: (body: { vehicleId: string; stationId: string }) =>
      request<{ assignment: OperatorAssignment }>("/api/v1/operator/assignment", {
        method: "PUT",
        body
      }),
    clearAssignment: () =>
      request<{ assignment: null }>("/api/v1/operator/assignment", { method: "DELETE" })
  },
  queues: {
    list: (params?: { stationId?: string; limit?: number }) => {
      const q = new URLSearchParams();
      if (params?.stationId) q.set("stationId", params.stationId);
      if (params?.limit) q.set("limit", String(params.limit));
      const qs = q.toString();
      return request<{ observations: QueueObservation[] }>(
        `/api/v1/queue-observations${qs ? `?${qs}` : ""}`
      );
    },
    create: (body: { stationId: string; queueSize: number; notes?: string }) =>
      request<{ observation: QueueObservation }>("/api/v1/queue-observations", {
        method: "POST",
        body
      }),
    join: (stationId: string) =>
      request<{ checkInId: string; sessionId: string; estimatedPosition: number }>(
        `/api/v1/stations/${stationId}/queue/join`,
        { method: "POST", body: { confirmed: true } }
      ),
    leave: (stationId: string) =>
      request<{ left: boolean }>(`/api/v1/stations/${stationId}/queue/leave`, {
        method: "POST",
        body: {}
      }),
    renew: (stationId: string) =>
      request<{ renewed: boolean; expiresAt: string }>(
        `/api/v1/stations/${stationId}/queue/renew`,
        { method: "POST", body: {} }
      ),
    live: (stationId: string) =>
      request<{ queue: QueueLive }>(`/api/v1/stations/${stationId}/queue/live`),
    me: (stationId: string) =>
      request<{ me: QueueMe }>(`/api/v1/stations/${stationId}/queue/me`),
    history: (limit = 10) =>
      request<{ history: QueueHistoryEntry[] }>(`/api/v1/queue/history?limit=${limit}`),
    correctPosition: (checkInId: string, position: number) =>
      request<{ corrected: boolean; estimatedPosition: number }>(
        `/api/v1/queue/check-ins/${checkInId}/position`,
        { method: "PATCH", body: { position } }
      )
  },
  demand: {
    list: () => request<{ stations: StationDemand[] }>("/api/v1/station-demand")
  },
  notifications: {
    list: (params?: { limit?: number; offset?: number }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set("limit", String(params.limit));
      if (params?.offset) q.set("offset", String(params.offset));
      const qs = q.toString();
      return request<{
        notifications: AppNotification[];
        unread: number;
        hasMore: boolean;
        limit: number;
        offset: number;
      }>(`/api/v1/notifications${qs ? `?${qs}` : ""}`);
    },
    markRead: (id: string) =>
      request<{ read: boolean }>(`/api/v1/notifications/${id}/read`, { method: "POST", body: {} }),
    markAllRead: () =>
      request<{ marked: number }>("/api/v1/notifications/read-all", { method: "POST", body: {} })
  },
  push: {
    config: () => request<{ enabled: boolean; publicKey: string }>("/api/v1/push/config"),
    subscribe: (subscription: PushSubscriptionJSON) =>
      request<{ subscribed: boolean }>("/api/v1/push/subscribe", {
        method: "POST",
        body: subscription
      }),
    unsubscribe: (endpoint: string) =>
      request<{ unsubscribed: boolean }>("/api/v1/push/unsubscribe", {
        method: "POST",
        body: { endpoint }
      })
  },
  vehicles: {
    list: (params?: { status?: string; stationId?: string }) => {
      const q = new URLSearchParams();
      if (params?.status) q.set("status", params.status);
      if (params?.stationId) q.set("stationId", params.stationId);
      const qs = q.toString();
      return request<{ vehicles: Vehicle[] }>(`/api/v1/vehicles${qs ? `?${qs}` : ""}`);
    },
    updateStatus: (id: string, status: VehicleStatus) =>
      request<{ vehicle: Vehicle }>(`/api/v1/vehicles/${id}/status`, {
        method: "PATCH",
        body: { status }
      })
  },
  fleet: {
    overview: () =>
      request<{
        totals: Record<string, number>;
        vehicles: Vehicle[];
        pendingDeployments: number;
        activeDeployments: number;
      }>("/api/v1/fleet/overview")
  },
  allocations: {
    list: () =>
      request<{ recommendations: Recommendation[]; generatedAt: string; disclaimer: string }>(
        "/api/v1/allocations/recommendations"
      )
  },
  coordination: {
    overview: () =>
      request<{
        overview: CoordinationOverviewCounts;
        recommendations: CoordinationRecommendation[];
        evaluatedAt: string;
      }>("/api/v1/coordination/overview"),
    recommendations: (params?: {
      status?: string;
      priority?: string;
      type?: string;
      stationId?: string;
      limit?: number;
      offset?: number;
    }) => {
      const q = new URLSearchParams();
      if (params?.status) q.set("status", params.status);
      if (params?.priority) q.set("priority", params.priority);
      if (params?.type) q.set("type", params.type);
      if (params?.stationId) q.set("stationId", params.stationId);
      if (params?.limit) q.set("limit", String(params.limit));
      if (params?.offset) q.set("offset", String(params.offset));
      const qs = q.toString();
      return request<{
        recommendations: CoordinationRecommendation[];
        total: number;
        limit: number;
        offset: number;
        hasMore: boolean;
      }>(`/api/v1/coordination/recommendations${qs ? `?${qs}` : ""}`);
    },
    get: (id: string) =>
      request<{ recommendation: CoordinationRecommendation }>(`/api/v1/coordination/recommendations/${id}`),
    stationPressure: (stationId: string) =>
      request<{ pressure: StationPressure }>(`/api/v1/coordination/stations/${stationId}/pressure`),
    dismiss: (id: string, note?: string) =>
      request<{ recommendation: CoordinationRecommendation }>(
        `/api/v1/coordination/recommendations/${id}/dismiss`,
        { method: "POST", body: { note: note ?? "" } }
      ),
    resolve: (id: string, note?: string) =>
      request<{ recommendation: CoordinationRecommendation }>(
        `/api/v1/coordination/recommendations/${id}/resolve`,
        { method: "POST", body: { note: note ?? "" } }
      )
  },
  deployments: {
    list: (params?: string | { status?: string; vehicleId?: string; limit?: number; offset?: number }) => {
      const q = new URLSearchParams();
      if (typeof params === "string" && params) q.set("status", params);
      if (typeof params === "object" && params) {
        if (params.status) q.set("status", params.status);
        if (params.vehicleId) q.set("vehicleId", params.vehicleId);
        if (params.limit) q.set("limit", String(params.limit));
        if (params.offset) q.set("offset", String(params.offset));
      }
      const qs = q.toString();
      return request<{
        deployments: Deployment[];
        limit?: number;
        offset?: number;
        hasMore?: boolean;
      }>(`/api/v1/deployments${qs ? `?${qs}` : ""}`);
    },
    get: (id: string) => request<{ deployment: Deployment; events: any[] }>(`/api/v1/deployments/${id}`),
    create: (body: { vehicleId: string; toStationId: string; reason: string }) =>
      request<{ deployment: Deployment }>("/api/v1/deployments", { method: "POST", body }),
    action: (id: string, action: string) =>
      request<{ deployment: Deployment }>(`/api/v1/deployments/${id}/${action.toLowerCase()}`, {
        method: "POST",
        body: {}
      })
  },
  validations: {
    boarding: (body: { qrToken?: string; ticketCode?: string; vehicleId: string; stationId: string }) =>
      request<ValidationResponse>("/api/v1/validations/boarding", { method: "POST", body }),
    dropoff: (body: { qrToken?: string; ticketCode?: string; vehicleId: string; stationId: string }) =>
      request<ValidationResponse>("/api/v1/validations/dropoff", { method: "POST", body }),
    list: (limit = 50) => request<{ validations: ValidationRecord[] }>(`/api/v1/validations?limit=${limit}`),
    lookup: (code: string) =>
      request<{
        ticket: {
          ticketCode: string;
          status: string;
          ticketType: string;
          studentName: string;
          priceKobo: number;
        };
      }>(`/api/v1/validations/lookup?code=${encodeURIComponent(code)}`)
  },
  admin: {
    users: () => request<{ users: User[] }>("/api/v1/admin/users"),
    updateRole: (id: string, role: Role) =>
      request<{ id: string; role: Role }>(`/api/v1/admin/users/${id}/role`, {
        method: "PATCH",
        body: { role }
      }),
    createStation: (body: { name: string; code: string; description?: string; active?: boolean }) =>
      request<{ station: Station }>("/api/v1/admin/stations", { method: "POST", body }),
    updateStation: (id: string, body: { name?: string; description?: string; active?: boolean }) =>
      request<{ station: Station }>(`/api/v1/admin/stations/${id}`, { method: "PATCH", body }),
    createPrice: (body: { name: string; description?: string; amountKobo: number; currency?: string }) =>
      request<{ ticketPrice: TicketPrice }>("/api/v1/admin/ticket-prices", {
        method: "POST",
        body
      }),
    updatePrice: (
      id: string,
      body: { name?: string; description?: string; amountKobo?: number; active?: boolean }
    ) =>
      request<{ ticketPrice: TicketPrice }>(`/api/v1/admin/ticket-prices/${id}`, {
        method: "PATCH",
        body
      }),
    createRoute: (body: { name: string; originStationId: string; destinationStationId: string }) =>
      request<{ route: Route }>("/api/v1/admin/routes", { method: "POST", body }),
    updateRoute: (id: string, body: { name?: string; active?: boolean }) =>
      request<{ route: Route }>(`/api/v1/admin/routes/${id}`, { method: "PATCH", body }),
    createVehicle: (body: { registrationNumber: string; capacity: number; homeStationId: string }) =>
      request<{ vehicleId: string }>("/api/v1/admin/vehicles", { method: "POST", body }),
    updateVehicle: (id: string, body: { capacity?: number; homeStationId?: string }) =>
      request<{ vehicle: Vehicle }>(`/api/v1/admin/vehicles/${id}`, { method: "PATCH", body }),
    auditLogs: (limit = 100) =>
      request<{ auditLogs: AuditLog[] }>(`/api/v1/admin/audit-logs?limit=${limit}`),
    stats: () => request<{ stats: Record<string, number> }>("/api/v1/admin/stats")
  }
};

/** Consumes the queue SSE stream, invoking onEvent whenever the queue changes. */
export async function streamQueueEvents(
  stationId: string,
  onEvent: () => void,
  signal: AbortSignal,
  onOpen?: () => void
): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}/api/v1/stations/${stationId}/queue/stream`, {
    headers,
    signal
  });
  if (!res.ok || !res.body) return;
  onOpen?.();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf("\n\n");
    while (idx >= 0) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      if (chunk.includes("event: queue")) onEvent();
      idx = buffer.indexOf("\n\n");
    }
  }
}
