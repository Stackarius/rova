# OAU Seat

**Digital campus transport ticketing and fleet intelligence for Obafemi Awolowo University.**

OAU Seat replaces paper transport tickets with digital QR tickets, gives operators a fast
server-verified scanning workflow, and gives coordinators transparent visibility into queues,
fleet distribution and recommended bus transfers.

> This is an independent student project and demonstration build. It is **not** officially
> endorsed by Obafemi Awolowo University (OAU) or any existing transport operator. It does not
> connect to official OAU systems. All seeded buses, prices, queues and statistics are
> **demonstration data** and are labelled as such in the product.

---

## What it does

- **Digital ticketing (core product).** Students buy a ticket, pay (Novac-ready, mock in dev),
  receive a secure QR ticket, and redeem it by scanning.
- **Operator validation.** Operators select a bus and station, scan a QR (or enter a code), and get
  high-contrast boarding / drop-off results. Every transition is enforced by the backend.
- **Stations & queue intelligence.** Manually reported queue observations with explicit source and
  freshness (Recent / Aging / Stale), plus an explainable wait-time estimate.
- **Fleet management.** Buses have a permanent **home station** and a **current station**, separate
  operational status, and temporary deployments that always return home.
- **Allocation recommendations.** A transparent, rule-based engine recommends transfers. It never
  dispatches a bus; a **coordinator** approves, dispatches and completes every transfer.
- **Admin.** Users & roles, stations, ticket prices, vehicles, and audit logs.

---

## Stack

| Layer     | Technology                                                        |
| --------- | ----------------------------------------------------------------- |
| Frontend  | Next.js 14 (App Router), TypeScript, Tailwind, Lucide, PWA         |
| Backend   | Go (net/http, modular monolith), pgx v5                            |
| Database  | PostgreSQL (local), SQL migrations embedded in the Go binary       |
| Payments  | Provider interface; **mock** for local dev, **Novac** adapter stub |

No Docker, Redis, Kafka, microservices, GPS or AI prediction is used.

---

## Repository layout

```
oau-seat/
├── apps/web/                 # Next.js PWA
│   ├── app/                  # routes: /, /login, /app (student), /operator, /coordinator, /admin
│   ├── components/           # design system + shells
│   ├── features/             # auth context, operator selection
│   ├── hooks/                # useAsync data hook
│   ├── lib/                  # api client, types, formatting, status maps
│   └── public/               # manifest, service worker, icons
├── api/
│   ├── cmd/server/           # API entrypoint
│   ├── cmd/seed/             # idempotent demo seeder
│   ├── internal/api/         # HTTP handlers (auth, tickets, payments, fleet, ...)
│   ├── internal/auth/        # bcrypt + JWT
│   ├── internal/domain/      # state machines, allocation engine, wait model (+ tests)
│   ├── internal/payments/    # provider interface, mock, Novac stub
│   └── internal/database/    # pool + embedded migrations
├── docs/DEMO_RUNBOOK.md
├── .env.example
└── pnpm-workspace.yaml
```

---

## Prerequisites

- Node.js 20+ and **pnpm** 10+
- Go 1.23+
- PostgreSQL running locally

---

## Setup (local)

### 1. Configure environment

Copy `.env.example` to `.env` (already created for you). **Replace `CHANGE_ME`** in `DATABASE_URL`
with your local PostgreSQL password:

```env
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/oau_seat?sslmode=disable
```

The API reads all secrets from the environment. `.env` is git-ignored. `JWT_SECRET` is already
generated locally.

> Recommended: use a dedicated role instead of `postgres`:
> ```sql
> CREATE ROLE oau_seat_app LOGIN PASSWORD 'choose-a-strong-password';
> CREATE DATABASE oau_seat OWNER oau_seat_app;
> ```
> then set `DATABASE_URL=postgres://oau_seat_app:PASSWORD@localhost:5432/oau_seat?sslmode=disable`.

### 2. Create schema + demo data

From the `api/` directory (loads `../.env`):

```powershell
cd api
go run ./cmd/seed
```

This runs migrations, then seeds demonstration stations, routes, buses, ticket prices, demo users,
queue observations and one historical deployment. It is idempotent and safe to re-run.

### 3. Run the API

```powershell
cd api
go run ./cmd/server
```

API listens on `http://localhost:8080`. Health check: `GET /health`.

### 4. Run the web app

From the repo root:

```powershell
pnpm install
pnpm dev
```

Open `http://localhost:3000`.

---

## Demo accounts (demonstration only)

| Role        | Email                       | Password         |
| ----------- | --------------------------- | ---------------- |
| Student     | `student@oau-seat.demo`     | `Student123!`    |
| Operator    | `operator@oau-seat.demo`    | `Operator123!`   |
| Coordinator | `coordinator@oau-seat.demo` | `Coordinator123!`|
| Admin       | `admin@oau-seat.demo`       | `Admin123!`      |

The login screen can fill these for you. They are seeded demo credentials, not production secrets.

---

## The 60-second demo

See [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md). In short:

1. **Student** → buy a ticket → pay on the **mock** checkout → get a QR ticket.
2. **Operator** → home → select bus + station → scanner → scan the QR → `BOARDING CONFIRMED` →
   scan again at drop-off → `TRIP COMPLETED`. A second boarding scan is rejected.
3. **Coordinator** → overview → see demand + a recommendation → create/approve transfer →
   dispatch → mark serving → initiate return → confirm return home.

Tip: to scan the student QR with a phone, sign in as student on one device (show QR) and operator
on another (camera). On desktop without a camera, use the operator **manual entry** field with the
ticket code.

---

## Payments (honest implementation)

- `PAYMENT_PROVIDER=mock` (default) simulates payment. The checkout screen is clearly labelled
  **Demo payment**, no card details are collected, and no real money moves.
- Tickets are issued **server-side only** inside a database transaction after the payment is marked
  successful. A ticket is unique per payment (`UNIQUE(payment_id)`) and idempotent on retries.
- The `NovacProvider` adapter is intentionally a **stub**. No Novac endpoints, headers, signatures
  or payloads are invented. Selecting `PAYMENT_PROVIDER=novac` without a documented contract fails
  loudly with a clear error. Implement the adapter from official Novac documentation, then wire
  `Initialize`, `Verify` and `ParseWebhook`.
- The webhook endpoint rejects mock/unknown webhooks. Real webhook signature verification must be
  implemented against the official provider contract before use.

---

## Security model

- Passwords hashed with **bcrypt**.
- JWT (HS256) bearer tokens with configurable TTL.
- **Role-based authorization enforced on the backend** for every protected route.
- SQL access via **pgx parameterised queries** (no string interpolation of user input).
- Ticket state transitions and deployment transitions are validated in Go **and** protected by
  database constraints/row locks.
- Exactly-once ticket issuance via `SELECT ... FOR UPDATE` + `UNIQUE(payment_id)`.
- Race-safe validation via `SELECT ... FOR UPDATE` on the ticket row.
- One active deployment per vehicle enforced by a **partial unique index**.
- In-memory rate limiting on auth endpoints.
- Audit log table for sensitive actions (payments, issuance, validation, role/vehicle/deployment
  changes).
- OpenAI-style "trust the client" is never used: the frontend cannot assert ticket or payment state.

### Deliberate demo trade-offs

- Auth tokens are stored in `localStorage` for the prototype (documented). For production, prefer
  httpOnly secure cookies + CSRF protection.
- In-memory rate limiting and `SELECT FOR UPDATE` are appropriate for a single-instance demo.

---

## Data model (highlights)

`users`, `stations`, `routes`, `ticket_prices`, `payments`, `tickets`, `ticket_validations`,
`vehicles`, `queue_observations`, `deployments`, `deployment_events`, `bus_events`, `audit_logs`.

Key rules:

- Money stored as integer **kobo** (1 NGN = 100 kobo).
- `tickets.payment_id` and `payments.reference` are unique.
- Partial unique index `uq_active_deployment_per_vehicle` allows one active deployment per vehicle.
- A vehicle's `home_station_id` is never overwritten by a deployment; only `current_station_id`
  changes and later returns home.

---

## API (v1, JSON)

```
GET  /health

POST /api/v1/auth/register        POST /api/v1/auth/login        GET /api/v1/auth/me

GET  /api/v1/ticket-prices
GET  /api/v1/tickets              GET  /api/v1/tickets/:id

POST /api/v1/payments/initialize
GET  /api/v1/payments/:reference/verify
POST /api/v1/payments/:reference/mock-confirm   (mock only)
POST /api/v1/payments/webhook

POST /api/v1/validations/boarding
POST /api/v1/validations/dropoff
GET  /api/v1/validations
GET  /api/v1/validations/lookup?code=

GET  /api/v1/stations
GET  /api/v1/queue-observations   POST /api/v1/queue-observations
GET  /api/v1/station-demand

GET  /api/v1/vehicles             PATCH /api/v1/vehicles/:id/status
GET  /api/v1/fleet/overview

GET  /api/v1/allocations/recommendations
GET  /api/v1/deployments          POST /api/v1/deployments
GET  /api/v1/deployments/:id
POST /api/v1/deployments/:id/{approve|reject|dispatch|serve|return|complete|cancel}

GET  /api/v1/admin/users          PATCH /api/v1/admin/users/:id/role
POST /api/v1/admin/stations       PATCH /api/v1/admin/stations/:id
POST /api/v1/admin/ticket-prices  PATCH /api/v1/admin/ticket-prices/:id
POST /api/v1/admin/vehicles
GET  /api/v1/admin/audit-logs     GET /api/v1/admin/stats
```

Errors are structured: `{ "error": { "code": "...", "message": "...", "details": {...} } }`.

---

## Testing

```powershell
# Backend business-logic tests (ticket lifecycle, deployment lifecycle, allocation, wait model)
cd api
go test ./...

# Backend build
go build ./...

# Frontend type-check + production build
pnpm --filter @oau-seat/web build
```

Covered by tests: ticket `ACTIVE → IN_USE → REDEEMED` transitions and duplicate-scan rejection;
deployment state machine (no dispatch before approval, no completion before return); queue
freshness; wait-estimate behaviour; allocation engine preserving donor coverage and lowering
confidence for stale data.

---

## PWA notes

- Web app manifest + installable icons + theme colour.
- Service worker (production only) caches static assets and an offline fallback, and uses a
  network-first strategy for navigations.
- **API responses are never cached** by the service worker. Validation always requires a live
  server call.
- A previously opened ticket screen keeps a local saved copy and shows an explicit "saved copy /
  may be out of date" banner when offline. An offline scan is never represented as a redemption.

---

## Known limitations / next steps

- Novac adapter and webhook verification are stubs pending official API documentation.
- Operator-to-bus assignment is demonstration-only (operators pick from active buses).
- Ticket expiry is modelled in the schema but not automatically enforced.
- Desktop dashboards could add richer filtering and pagination for large fleets.
