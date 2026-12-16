#!/usr/bin/env node
// OAU Seat end-to-end API verification (cross-platform, Node 20+).
//
// Exercises the demo-critical flows against a running API and database:
//   auth -> ticket purchase (mock payment) -> QR validation -> deployment lifecycle
//   -> admin/role enforcement.
//
// Usage:
//   node scripts/e2e.mjs
//   BASE_URL=http://127.0.0.1:8080 node scripts/e2e.mjs
//
// Prerequisites: the API is running and the demo seed has been applied
// (`go run ./cmd/seed`). Exit code is non-zero if any check fails.

const base = (process.env.BASE_URL || "http://127.0.0.1:8080").replace(/\/+$/, "");

let pass = 0;
let fail = 0;

function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}${detail ? "  " + detail : ""}`);
  } else {
    fail++;
    console.log(`FAIL  ${name}${detail ? "  " + detail : ""}`);
  }
}

async function req(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

async function login(email, password) {
  const r = await req("POST", "/api/v1/auth/login", { body: { email, password } });
  if (!r.ok) throw new Error(`login failed for ${email}: HTTP ${r.status}`);
  return r.data;
}

console.log("== Health ==");
const health = (await req("GET", "/health")).data;
check("api healthy", health?.status === "ok" && health?.database === "ok", `payment=${health?.payment}`);

console.log("== Auth ==");
const student = await login("student@rova.demo", "Student123!");
const operator = await login("operator@rova.demo", "Operator123!");
const coord = await login("coordinator@rova.demo", "Coordinator123!");
const admin = await login("admin@rova.demo", "Admin123!");
check("student login", student.user.role === "STUDENT");
check("operator login", operator.user.role === "OPERATOR");
check("coordinator login", coord.user.role === "COORDINATOR");
check("admin login", admin.user.role === "ADMIN");

console.log("== Transaction passcode ==");
const passcode = "246810";
const setPasscode = await req("POST", "/api/v1/auth/transaction-passcode", {
  token: student.token,
  body: { password: "Student123!", newPasscode: passcode }
});
check("transaction passcode set", setPasscode.ok && setPasscode.data.set === true);
const wrongPasscode = await req("POST", "/api/v1/wallet/fund", {
  token: student.token,
  body: { amountKobo: 100000, passcode: "999999" }
});
check("wrong passcode rejected", !wrongPasscode.ok && wrongPasscode.status === 401, `http=${wrongPasscode.status}`);

console.log("== Ticketing + mock payment ==");
const prices = (await req("GET", "/api/v1/ticket-prices", { token: student.token })).data;
const price = prices.ticketPrices.find((p) => p.active);
check("ticket price available", Boolean(price), `price=${price?.name}`);
const init = await req("POST", "/api/v1/payments/initialize", {
  token: student.token,
  body: { ticketPriceId: price.id, passcode }
});
const ref = init.data.payment.reference;
check("payment initialized", init.data.payment.status === "PENDING", `ref=${ref}`);
check("checkout url present", String(init.data.checkoutUrl).includes("/app/checkout/"), init.data.checkoutUrl);
const c1 = await req("POST", `/api/v1/payments/${ref}/mock-confirm`, { token: student.token, body: {} });
const ticket = c1.data.ticket;
check("ticket issued ACTIVE", ticket.status === "ACTIVE", `code=${ticket.ticketCode}`);
const c2 = await req("POST", `/api/v1/payments/${ref}/mock-confirm`, { token: student.token, body: {} });
check("mock-confirm idempotent", c2.data.ticket.id === ticket.id);

console.log("== Operator validation ==");
const vehicles = (await req("GET", "/api/v1/vehicles", { token: operator.token })).data;
const vehicle = vehicles.vehicles.find((v) => v.status !== "OUT_OF_SERVICE");
const stations = (await req("GET", "/api/v1/stations", { token: operator.token })).data;
const station = stations.stations[0];
const vbody = { qrToken: ticket.qrToken, vehicleId: vehicle.id, stationId: station.id };
const b1 = await req("POST", "/api/v1/validations/boarding", { token: operator.token, body: vbody });
check("boarding accepted", b1.ok && b1.data.result.ticketStatus === "IN_USE", `bus=${vehicle.registrationNumber}`);
const b2 = await req("POST", "/api/v1/validations/boarding", { token: operator.token, body: vbody });
check("duplicate boarding rejected", !b2.ok && b2.status === 409, `http=${b2.status}`);
const d1 = await req("POST", "/api/v1/validations/dropoff", { token: operator.token, body: vbody });
check("dropoff accepted", d1.ok && d1.data.result.ticketStatus === "REDEEMED");
const d2 = await req("POST", "/api/v1/validations/dropoff", { token: operator.token, body: vbody });
check("duplicate dropoff rejected", !d2.ok && d2.status === 409, `http=${d2.status}`);

console.log("== Deployment lifecycle ==");
const rec = await req("GET", "/api/v1/allocations/recommendations", { token: coord.token });
check("recommendations endpoint", Array.isArray(rec.data.recommendations), `count=${rec.data.recommendations?.length}`);
const veh2 = (await req("GET", "/api/v1/vehicles", { token: coord.token })).data;
const depVehicle = veh2.vehicles.find((v) => v.status !== "OUT_OF_SERVICE" && !v.activeDeploymentId);
const dest = stations.stations.find((s) => s.active && s.id !== depVehicle.currentStationId);
const created = await req("POST", "/api/v1/deployments", {
  token: coord.token,
  body: { vehicleId: depVehicle.id, toStationId: dest.id, reason: "E2E verification transfer" }
});
check("deployment created PROPOSED", created.ok && created.data.deployment.status === "PROPOSED");
const depId = created.data.deployment.id;
const cycle = [];
for (const act of ["approve", "dispatch", "serve", "return", "complete"]) {
  const r = await req("POST", `/api/v1/deployments/${depId}/${act}`, { token: coord.token, body: {} });
  cycle.push({ act, ok: r.ok, status: r.ok ? r.data.deployment.status : `HTTP ${r.status}` });
}
for (const c of cycle) console.log(`   ${c.act} -> ${c.status}`);
check("deployment completed", cycle.at(-1).status === "COMPLETED");
const after = await req("GET", `/api/v1/deployments/${depId}`, { token: coord.token });
check("deployment events recorded", after.data.events.length >= 5, `events=${after.data.events.length}`);

console.log("== Operator assignment ==");
const activeStation = stations.stations.find((st) => st.active) ?? station;
const assign = await req("PUT", "/api/v1/operator/assignment", {
  token: operator.token,
  body: { vehicleId: vehicle.id, stationId: activeStation.id }
});
check("assignment saved", assign.ok && assign.data.assignment?.vehicleId === vehicle.id);
const readAssign = await req("GET", "/api/v1/operator/assignment", { token: operator.token });
check("assignment readable", readAssign.data.assignment?.stationId === activeStation.id);
const clearAssign = await req("DELETE", "/api/v1/operator/assignment", { token: operator.token });
check("assignment cleared", clearAssign.ok && clearAssign.data.assignment === null);

console.log("== Ticket cancellation ==");
const init2 = await req("POST", "/api/v1/payments/initialize", {
  token: student.token,
  body: { ticketPriceId: price.id, passcode }
});
const ref2 = init2.data.payment.reference;
const ticket2 = (await req("POST", `/api/v1/payments/${ref2}/mock-confirm`, { token: student.token, body: {} })).data.ticket;
const cancel1 = await req("POST", `/api/v1/tickets/${ticket2.id}/cancel`, { token: student.token, body: {} });
check("active ticket cancelled", cancel1.ok && cancel1.data.ticket.status === "CANCELLED");
const cancel2 = await req("POST", `/api/v1/tickets/${ticket2.id}/cancel`, { token: student.token, body: {} });
check("double cancel rejected", !cancel2.ok && cancel2.status === 409, `http=${cancel2.status}`);
const cancelOther = await req("POST", `/api/v1/tickets/${ticket.id}/cancel`, { token: operator.token, body: {} });
check("non-student cannot cancel", !cancelOther.ok && cancelOther.status === 403, `http=${cancelOther.status}`);

console.log("== Queue verification ==");
const obs = await req("POST", "/api/v1/queue-observations", {
  token: student.token,
  body: { stationId: station.id, queueSize: 9, notes: "E2E rider report" }
});
const obsId = obs.data.observation.id;
check("student report unverified", obs.ok && obs.data.observation.verificationStatus === "UNVERIFIED");
const verify = await req("POST", `/api/v1/queue-observations/${obsId}/verify`, {
  token: coord.token,
  body: { status: "VERIFIED" }
});
check("coordinator verifies report", verify.ok && verify.data.observation.verificationStatus === "VERIFIED");
const reject = await req("POST", `/api/v1/queue-observations/${obsId}/verify`, {
  token: coord.token,
  body: { status: "REJECTED" }
});
check("coordinator can reject report", reject.ok && reject.data.observation.verificationStatus === "REJECTED");
const badVerify = await req("POST", `/api/v1/queue-observations/${obsId}/verify`, {
  token: student.token,
  body: { status: "VERIFIED" }
});
check("student cannot verify", !badVerify.ok && badVerify.status === 403, `http=${badVerify.status}`);

console.log("== Queue position (join / see / correct / renew / leave) ==");
// A second student lets us exercise real position correction (you can't correct
// to the position you already hold).
const spareEmail = `e2e-spare-${Date.now()}@oau-seat.test`;
const spare = await req("POST", "/api/v1/auth/register", {
  body: { name: "E2E Spare", email: spareEmail, password: "Spare123!" }
});
check("spare student registered", spare.ok && Boolean(spare.data.token));
const spareToken = spare.data.token;

const qStation = activeStation.id;
const spareJoin = await req("POST", `/api/v1/stations/${qStation}/queue/join`, {
  token: spareToken,
  body: { confirmed: true }
});
check("spare student joined queue", spareJoin.ok, `position=${spareJoin.data.estimatedPosition}`);
const join = await req("POST", `/api/v1/stations/${qStation}/queue/join`, {
  token: student.token,
  body: { confirmed: true }
});
check("student joined queue", join.ok && join.data.estimatedPosition >= 2, `position=${join.data.estimatedPosition}`);
const joinDup = await req("POST", `/api/v1/stations/${qStation}/queue/join`, {
  token: student.token,
  body: { confirmed: true }
});
check("duplicate join rejected", !joinDup.ok && joinDup.status === 409, `http=${joinDup.status}`);
const live1 = await req("GET", `/api/v1/stations/${qStation}/queue/live`, { token: student.token });
const mine = live1.data.queue.participants.find((pt) => pt.isCurrentUser);
check(
  "live view marks the student as current user",
  live1.ok && mine?.checkInId === join.data.checkInId,
  `size=${live1.data.queue?.estimatedQueueSize}`
);
const me1 = await req("GET", `/api/v1/stations/${qStation}/queue/me`, { token: student.token });
check("student sees own position", me1.ok && me1.data.me.active === true && me1.data.me.estimatedPosition >= 2);
const corrected = await req("PATCH", `/api/v1/queue/check-ins/${join.data.checkInId}/position`, {
  token: student.token,
  body: { position: 1 }
});
check("position correction accepted", corrected.ok && corrected.data.estimatedPosition === 1);
const renewed = await req("POST", `/api/v1/stations/${qStation}/queue/renew`, {
  token: student.token,
  body: {}
});
check("check-in renewed", renewed.ok && renewed.data.renewed === true && Boolean(renewed.data.expiresAt));
const left = await req("POST", `/api/v1/stations/${qStation}/queue/leave`, {
  token: student.token,
  body: {}
});
check("student left queue", left.ok && left.data.left === true);
const meLeft = await req("GET", `/api/v1/stations/${qStation}/queue/me`, { token: student.token });
check("position cleared after leaving", meLeft.ok && meLeft.data.me.active === false);
await req("POST", `/api/v1/stations/${qStation}/queue/leave`, { token: spareToken, body: {} });

console.log("== Boarding scan updates queue ==");
const join2 = await req("POST", `/api/v1/stations/${qStation}/queue/join`, {
  token: student.token,
  body: { confirmed: true }
});
check("student rejoined queue", join2.ok);
const init3 = await req("POST", "/api/v1/payments/initialize", {
  token: student.token,
  body: { ticketPriceId: price.id, passcode }
});
const ticket3 = (
  await req("POST", `/api/v1/payments/${init3.data.payment.reference}/mock-confirm`, {
    token: student.token,
    body: {}
  })
).data.ticket;
const boardQueue = await req("POST", "/api/v1/validations/boarding", {
  token: operator.token,
  body: { qrToken: ticket3.qrToken, vehicleId: vehicle.id, stationId: qStation }
});
check("boarding accepted", boardQueue.ok);
const meBoarded = await req("GET", `/api/v1/stations/${qStation}/queue/me`, { token: student.token });
check(
  "boarding removed the queue check-in",
  meBoarded.ok && meBoarded.data.me.active === false,
  `status=${meBoarded.data.me.status}`
);
const live2 = await req("GET", `/api/v1/stations/${qStation}/queue/live`, { token: student.token });
check(
  "boarded check-in gone from live queue",
  live2.ok && !live2.data.queue.participants.some((pt) => pt.checkInId === join2.data.checkInId),
  `participants=${live2.data.queue?.participants.length}`
);

console.log("== Mobility wallet ==");
const w0 = await req("GET", "/api/v1/wallet", { token: student.token });
check("wallet created on first read", w0.ok && w0.data.wallet?.currency === "NGN");
const startingBalance = w0.data.wallet.balanceKobo;
const fundAmount = 100000; // ₦1,000
const fund = await req("POST", "/api/v1/wallet/fund", {
  token: student.token,
  body: { amountKobo: fundAmount, passcode }
});
const fundRef = fund.data.transaction.reference;
check("wallet funding initialized", fund.ok && fund.data.transaction.status === "PENDING", `ref=${fundRef}`);
const badAmount = await req("POST", "/api/v1/wallet/fund", { token: student.token, body: { amountKobo: 1 } });
check("below-minimum funding rejected", !badAmount.ok && badAmount.status === 400);
const confirm = await req("POST", "/api/v1/wallet/mock-confirm-funding", {
  token: student.token,
  body: { reference: fundRef }
});
check("wallet funded (mock)", confirm.ok && confirm.data.transaction.status === "SUCCESSFUL");
const confirmAgain = await req("POST", "/api/v1/wallet/mock-confirm-funding", {
  token: student.token,
  body: { reference: fundRef }
});
const w1 = await req("GET", "/api/v1/wallet", { token: student.token });
check(
  "balance credited exactly once",
  w1.ok && w1.data.wallet.balanceKobo === startingBalance + fundAmount,
  `balance=${w1.data.wallet.balanceKobo}`
);
check("duplicate funding confirmation is a no-op", confirmAgain.ok);

const idemKey = `e2e-wallet-${Date.now()}`;
const purchase = await req("POST", "/api/v1/wallet/ticket-purchase", {
  token: student.token,
  body: { ticketPriceId: price.id, idempotencyKey: idemKey, passcode }
});
check("wallet ticket purchased", purchase.ok && purchase.data.ticket?.status === "ACTIVE", `code=${purchase.data.ticket?.ticketCode}`);
const purchaseReplay = await req("POST", "/api/v1/wallet/ticket-purchase", {
  token: student.token,
  body: { ticketPriceId: price.id, idempotencyKey: idemKey, passcode }
});
check(
  "duplicate purchase request replayed",
  purchaseReplay.ok && purchaseReplay.data.ticket?.id === purchase.data.ticket?.id
);
const w2 = await req("GET", "/api/v1/wallet", { token: student.token });
check(
  "wallet debited once",
  w2.data.wallet.balanceKobo === w1.data.wallet.balanceKobo - price.amountKobo,
  `balance=${w2.data.wallet.balanceKobo}`
);
const cancel = await req("POST", `/api/v1/tickets/${purchase.data.ticket.id}/cancel`, {
  token: student.token,
  body: {}
});
check("wallet ticket cancelled with refund", cancel.ok && cancel.data.refund?.type === "REFUND");
const w3 = await req("GET", "/api/v1/wallet", { token: student.token });
check(
  "refund restored the balance",
  w3.data.wallet.balanceKobo === w2.data.wallet.balanceKobo + price.amountKobo,
  `balance=${w3.data.wallet.balanceKobo}`
);
const cancelAgain = await req("POST", `/api/v1/tickets/${purchase.data.ticket.id}/cancel`, {
  token: student.token,
  body: {}
});
check("second cancellation rejected", !cancelAgain.ok && cancelAgain.status === 409);
const foreignTx = await req("GET", `/api/v1/wallet/transactions/${purchase.data.transaction.id}`, {
  token: spareToken
});
check("wallet transaction ownership enforced", !foreignTx.ok && foreignTx.status === 404, `http=${foreignTx.status}`);

console.log("== Admin + role enforcement ==");
const stats = await req("GET", "/api/v1/admin/stats", { token: admin.token });
check("admin stats", Boolean(stats.data.stats));
const forbidden = await req("GET", "/api/v1/admin/users", { token: student.token });
check("student blocked from admin", !forbidden.ok && forbidden.status === 403, `http=${forbidden.status}`);
const lookup = await req("GET", `/api/v1/validations/lookup?code=${ticket.ticketCode}`, { token: operator.token });
check("operator lookup works", lookup.ok && lookup.data.ticket.ticketCode === ticket.ticketCode);

console.log("== Routes + audit pagination ==");
const routeStations = stations.stations;
const route = await req("POST", "/api/v1/admin/routes", {
  token: admin.token,
  body: { name: "E2E route", originStationId: routeStations[0].id, destinationStationId: routeStations[1].id }
});
check("route created", route.ok && route.data.route.name === "E2E route");
const routes = await req("GET", "/api/v1/routes", { token: admin.token });
check("route listed", routes.data.routes.some((rt) => rt.id === route.data.route.id));
const routeOff = await req("PATCH", `/api/v1/admin/routes/${route.data.route.id}`, {
  token: admin.token,
  body: { active: false }
});
check("route deactivated", routeOff.ok && routeOff.data.route.active === false);
const badRoute = await req("POST", "/api/v1/admin/routes", {
  token: admin.token,
  body: { name: "Bad", originStationId: routeStations[0].id, destinationStationId: routeStations[0].id }
});
check("same-station route rejected", !badRoute.ok && badRoute.status === 400);
const auditPage = await req("GET", "/api/v1/admin/audit-logs?limit=2&offset=0", { token: admin.token });
check("audit pagination", auditPage.ok && auditPage.data.auditLogs.length <= 2 && auditPage.data.limit === 2);
const auditFilter = await req("GET", "/api/v1/admin/audit-logs?action=route.", { token: admin.token });
check("audit action filter", auditFilter.ok && auditFilter.data.auditLogs.every((a) => a.action.startsWith("route.")));

console.log("== Transport providers ==");
const discovery = await req("GET", "/api/v1/transport/services", { token: student.token });
check("transport services listed", discovery.ok && discovery.data.services.length > 0, `count=${discovery.data.services?.length}`);
const unverified = discovery.data.services.find((s) => !s.fareVerified);
check("unverified fare hidden from students", !unverified || unverified.fareKobo === null);
const providers = await req("GET", "/api/v1/transport/providers", { token: student.token });
check("transport providers listed", providers.ok && providers.data.providers.length > 0);
const opProfile = await req("GET", "/api/v1/provider/profile", { token: operator.token });
check("operator linked to a provider", opProfile.ok && Boolean(opProfile.data.provider));
const ownServices = await req("GET", "/api/v1/provider/services", { token: operator.token });
const own = ownServices.data.services[0];
const statusUpdate = await req("PATCH", `/api/v1/provider/services/${own.id}/status`, {
  token: operator.token,
  body: { vehiclesAvailable: 2, serviceStatus: "AVAILABLE", statusNote: "E2E update" }
});
check("operator reports availability", statusUpdate.ok && statusUpdate.data.service.vehiclesAvailable === 2);
const foreign = discovery.data.services.find((s) => s.providerId !== opProfile.data.provider.id);
if (foreign) {
  const denied = await req("PATCH", `/api/v1/provider/services/${foreign.id}/status`, {
    token: operator.token,
    body: { vehiclesAvailable: 0 }
  });
  check("operator blocked from another provider", !denied.ok && denied.status === 403, `http=${denied.status}`);
}
const createdProvider = await req("POST", "/api/v1/provider/providers", {
  token: coord.token,
  body: { name: `E2E Transit ${Date.now()}` }
});
check("coordinator registers provider", createdProvider.ok && Boolean(createdProvider.data.provider?.id));
const e2eProviderId = createdProvider.data.provider.id;
const activeStations = stations.stations.filter((s) => s.active);
const e2eService = await req("POST", "/api/v1/provider/services", {
  token: coord.token,
  body: {
    providerId: e2eProviderId,
    name: "E2E shuttle",
    category: "CAMPUS_BUS",
    originStationId: activeStations[0].id,
    destinationStationId: activeStations[1].id,
    fareKobo: 12300,
    capacity: 20
  }
});
check("coordinator creates service", e2eService.ok && e2eService.data.service.fareVerified === false);
const verifiedFare = await req("PATCH", `/api/v1/provider/services/${e2eService.data.service.id}`, {
  token: coord.token,
  body: { fareVerified: true }
});
check(
  "coordinator verifies fare",
  verifiedFare.ok && verifiedFare.data.service.fareKobo === 12300 && verifiedFare.data.service.fareVerified === true
);
const opVerify = await req("PATCH", `/api/v1/provider/services/${own.id}`, {
  token: operator.token,
  body: { fareVerified: true }
});
check("operator cannot verify fares", !opVerify.ok && opVerify.status === 403, `http=${opVerify.status}`);
const deactivate = await req("PATCH", `/api/v1/provider/services/${e2eService.data.service.id}`, {
  token: coord.token,
  body: { active: false }
});
check("service deactivated", deactivate.ok && deactivate.data.service.active === false);

console.log("== Coordination intelligence ==");
const coordOverview = await req("GET", "/api/v1/coordination/overview", { token: coord.token });
check(
  "coordinator overview",
  coordOverview.ok && typeof coordOverview.data.overview?.open === "number",
  `open=${coordOverview.data.overview?.open}`
);
const open1 = await req("GET", "/api/v1/coordination/recommendations?status=OPEN", { token: coord.token });
check("recommendations generated from operational data", open1.ok && open1.data.recommendations.length > 0, `total=${open1.data.total}`);
const open2 = await req("GET", "/api/v1/coordination/recommendations?status=OPEN", { token: coord.token });
check(
  "no duplicate unresolved recommendations",
  open1.ok && open2.ok &&
    open1.data.recommendations.map((r) => r.id).sort().join(",") === open2.data.recommendations.map((r) => r.id).sort().join(",")
);
const studentCoord = await req("GET", "/api/v1/coordination/recommendations", { token: student.token });
check("student blocked from coordination", !studentCoord.ok && studentCoord.status === 403, `http=${studentCoord.status}`);
const operatorCoord = await req("GET", "/api/v1/coordination/overview", { token: operator.token });
check("operator blocked from coordination", !operatorCoord.ok && operatorCoord.status === 403, `http=${operatorCoord.status}`);
const recId = open1.data.recommendations[0].id;
const recDetail = await req("GET", `/api/v1/coordination/recommendations/${recId}`, { token: coord.token });
check(
  "recommendation detail with evidence",
  recDetail.ok && recDetail.data.recommendation.id === recId &&
    Array.isArray(recDetail.data.recommendation.evidence.dataSources)
);
const stationRec = open1.data.recommendations.find((r) => r.affectedStationId);
if (stationRec) {
  const pressure = await req("GET", `/api/v1/coordination/stations/${stationRec.affectedStationId}/pressure`, {
    token: coord.token
  });
  check(
    "station pressure",
    pressure.ok && typeof pressure.data.pressure.queueSize === "number" && typeof pressure.data.pressure.band === "string",
    `band=${pressure.data.pressure?.band}`
  );
}
const dismiss = await req("POST", `/api/v1/coordination/recommendations/${recId}/dismiss`, {
  token: coord.token,
  body: { note: "E2E dismiss" }
});
check("recommendation dismissed", dismiss.ok && dismiss.data.recommendation.status === "DISMISSED");
const resolveAgain = await req("POST", `/api/v1/coordination/recommendations/${recId}/resolve`, {
  token: coord.token,
  body: {}
});
check("non-open recommendation cannot be resolved", !resolveAgain.ok && resolveAgain.status === 409, `http=${resolveAgain.status}`);
const history = await req("GET", "/api/v1/coordination/recommendations?status=DISMISSED&limit=50", { token: coord.token });
check(
  "dismissed recommendation retained in history",
  history.ok && history.data.recommendations.some((r) => r.id === recId)
);
const badFilter = await req("GET", "/api/v1/coordination/recommendations?status=BOGUS", { token: coord.token });
check("invalid recommendation filter rejected", !badFilter.ok && badFilter.status === 400, `http=${badFilter.status}`);

console.log(`== RESULT: ${pass} passed, ${fail} failed ==`);
process.exit(fail > 0 ? 1 : 0);
