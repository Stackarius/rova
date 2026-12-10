import { getToken } from "./token";
import type {
  AuditLog,
  CheckoutInfo,
  Deployment,
  Payment,
  QueueObservation,
  Recommendation,
  Station,
  StationDemand,
  Ticket,
  TicketPrice,
  User,
  ValidationRecord,
  ValidationResponse,
  Vehicle,
  VehicleStatus,
  Role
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

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.auth !== false) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store"
    });
  } catch {
    throw new ApiError(
      "Cannot reach the OAU Seat server. Check your connection and try again.",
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
    me: () => request<{ user: User }>("/api/v1/auth/me")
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
    initialize: (ticketPriceId: string) =>
      request<{ payment: Payment; checkout: CheckoutInfo; checkoutUrl: string }>(
        "/api/v1/payments/initialize",
        { method: "POST", body: { ticketPriceId } }
      ),
    verify: (reference: string) =>
      request<{ payment: Payment; ticket: Ticket | null; mock: boolean }>(
        `/api/v1/payments/${encodeURIComponent(reference)}/verify`
      ),
    mockConfirm: (reference: string) =>
      request<{ payment: Payment; ticket: Ticket; mock: boolean }>(
        `/api/v1/payments/${encodeURIComponent(reference)}/mock-confirm`,
        { method: "POST", body: {} }
      )
  },
  stations: {
    list: () => request<{ stations: Station[] }>("/api/v1/stations")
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
      })
  },
  demand: {
    list: () => request<{ stations: StationDemand[] }>("/api/v1/station-demand")
  },
  vehicles: {
    list: () => request<{ vehicles: Vehicle[] }>("/api/v1/vehicles"),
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
  deployments: {
    list: (status?: string) =>
      request<{ deployments: Deployment[] }>(
        `/api/v1/deployments${status ? `?status=${status}` : ""}`
      ),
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
    createVehicle: (body: { registrationNumber: string; capacity: number; homeStationId: string }) =>
      request<{ vehicleId: string }>("/api/v1/admin/vehicles", { method: "POST", body }),
    auditLogs: (limit = 100) =>
      request<{ auditLogs: AuditLog[] }>(`/api/v1/admin/audit-logs?limit=${limit}`),
    stats: () => request<{ stats: Record<string, number> }>("/api/v1/admin/stats")
  }
};
