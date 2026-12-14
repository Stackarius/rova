# ROVA — Demo Runbook

A tight, repeatable demo that shows the full value proposition:

**Digital ticketing + operational visibility + intelligent fleet allocation.**

> Everything below uses **demonstration data**. Bus registrations, stations, ticket prices, queue
> sizes and the historical deployment are seeded examples, not live OAU data. ROVA is not
> officially endorsed by the university or its transport operators.

## Before you start

- API running: `cd api; go run ./cmd/server` (port 8080)
- Web running: `pnpm dev` (port 3000)
- Seed data loaded: `cd api; go run ./cmd/seed`

Use two browser windows (or your phone + laptop) so the student and operator roles can act at once.

---

## Part A — Student buys a digital ticket (core)

1. Open `http://localhost:3000`, log in as **Student**
   (`student@rova.demo` / `Student123!`).
2. Home shows the prominent **Buy ticket** action and current queue snapshot.
3. Tap **Buy ticket** → choose a ticket type (prices are labelled demo) → **Continue to payment**.
4. On the clearly-labelled **Demo payment** checkout, tap **Pay ₦… (Demo)**.
5. A QR ticket is issued. Tap **Show QR**.

Talking point: tickets are issued only after the backend marks the payment successful **inside a
transaction**; the frontend cannot fake success. One payment yields exactly one ticket.

---

## Part B — Operator validates boarding and drop-off

1. In the second window, log in as **Operator**
   (`operator@rova.demo` / `Operator123!`).
2. Operator home → choose a **bus** and **station** → **Save assignment**.
3. Tap **Open scanner**.
4. With **Boarding** selected, scan the student's QR (or expand **Manual ticket entry** and paste
   the ticket code).
5. You should see a large **BOARDING CONFIRMED** screen.
6. Switch to **Drop-off**, scan the same ticket → **TRIP COMPLETED**.
7. Scan it again → it is **NOT ACCEPTED** with a clear reason.

Talking points:

- A ticket is `ACTIVE → IN_USE → REDEEMED`; the backend rejects a second boarding or second
  drop-off, with row locking to prevent concurrent double redemption.
- The QR encodes a random opaque token, not personal data.
- Validation always requires a server round-trip — an offline scan is never treated as success.

---

## Part C — Coordinator sees demand and manages a transfer

1. Log in as **Coordinator** (`coordinator@rova.demo` / `Coordinator123!`).
2. **Overview** shows fleet totals, stations needing attention, active deployments, and
   **Allocation recommendations** with confidence and reasons.
3. A recommendation explains why a donor station (with spare buses) should support a busy station,
   and notes that donor coverage is preserved.
4. Tap **Create transfer** on a recommendation (or **New transfer** on the Deployments page).
5. On **Deployments**, walk the lifecycle:
   - **Approve** the proposed transfer.
   - **Dispatch bus** → the vehicle becomes temporarily deployed.
   - **Mark serving at destination** → current station updates, home station is unchanged.
   - **Initiate return home**.
   - **Confirm return to home** → the bus returns to `AT_HOME_STATION`.
6. **Fleet** shows home vs current station for every bus; a deployed bus keeps its home.
7. **Stations** shows freshness indicators; stale data is flagged and lowers recommendation
   confidence.

Talking points:

- The engine recommends; the coordinator decides. No autonomous dispatch.
- `PROPOSED → APPROVED → DISPATCHED → SERVING → RETURNING → COMPLETED`, with `REJECTED` /
  `CANCELLED` branches. Invalid transitions (e.g. dispatch before approval) are rejected.
- One active deployment per vehicle is enforced by a database partial unique index.

---

## Part D — Queue reporting & freshness

1. As **Student**, go to **Stations**, open **Report queue** on any station, submit a size.
2. The report shows as unverified with its freshness. Coordinator/operator reports are marked
   verified.
3. Wait estimates use queue size ÷ estimated boarding throughput and expand into a range when
   uncertainty is high; insufficient data shows **Insufficient live data** rather than a fake number.

---

## Part E — Transport discovery & provider availability

1. As **Student**, open **Transport** (bottom navigation). The page lists campus
   buses, Town-Gboro, cabs and keke by provider, with boarding station,
   destination, vehicles reported and freshness.
2. Fares appear only when verified; unverified fares read **Not verified**.
   A service whose status has not been updated recently shows **Status unknown**
   with a stale-information warning instead of a made-up availability.
3. As **Operator**, open **Provider**. The seeded operator is linked to
   *Campus Shuttle (Demo)*. Report vehicles available, service status, capacity
   and a note, then save. The student's discovery page reflects it.
4. As **Coordinator**, open **Transport**. Switch providers, verify an
   unverified fare, or create a service. The operator cannot verify fares or
   edit another provider's service (enforced by the backend).
5. The coordinator **Overview** now also summarises transport availability and
   flags stale/unknown services.

Talking point: availability is derived server-side from the report plus its
age, and all demo providers are labelled **Demo** - ROVA does not claim real
partnerships, fares or schedules.

---

## Part F — Admin

1. Log in as **Admin** (`admin@rova.demo` / `Admin123!`).
2. **Users** — change a role (the last admin cannot be demoted; actions are audited).
3. **Catalog** — activate/deactivate stations, update ticket prices.
4. **Vehicles** — register a bus with a home station.
5. **Audit** — view the recorded sensitive actions from your demo session.

---

## Reset the demo (optional)

Re-running the seeder is idempotent and will not duplicate data:

```powershell
cd api
go run ./cmd/seed
```

To fully reset, drop and recreate the database, then run the seeder again.
