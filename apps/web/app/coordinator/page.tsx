"use client";

import { AlertTriangle, ArrowRight, Bus, RefreshCw, Route, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { CoordinationOverviewCounts, CoordinationRecommendation, Deployment, Recommendation, StationDemand, TransportService } from "@/lib/types";
import { formatWait, freshnessLabel, timeAgo } from "@/lib/format";
import { deploymentNextAction, deploymentStatus, freshnessTone } from "@/lib/status";
import { Alert, Badge, Button, Card, CardBody, ScreenHeader, Skeleton, Stat } from "@/components/ui";
import { RecommendationCard as IntelligenceCard } from "@/features/coordination/recommendations";

export default function CoordinatorOverviewPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [fleet, demand, recs, deployments, transport, intelligence] = await Promise.all([
      api.fleet.overview(),
      api.demand.list(),
      api.allocations.list(),
      api.deployments.list(),
      api.transport.services(),
      api.coordination.overview()
    ]);
    return {
      fleet,
      demand: demand.stations,
      recommendations: recs.recommendations,
      generatedAt: recs.generatedAt,
      deployments: deployments.deployments,
      transport: transport.services,
      intelligence
    };
  }, []);

  const attention = [...(data?.demand ?? [])]
    .filter((s) => s.hasObservation)
    .sort((a, b) => b.waitEstimate.pointMinutes - a.waitEstimate.pointMinutes)
    .slice(0, 4);

  const active = (data?.deployments ?? []).filter((d) =>
    ["APPROVED", "DISPATCHED", "SERVING", "RETURNING"].includes(d.status)
  );

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Operations overview"
        subtitle="Fleet, demand and recommended transfers."
        action={
          <button
            onClick={reload}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink-muted hover:bg-surface-secondary"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />

      {error && (
        <Alert tone="danger" title="Couldn’t load operations data">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)
        ) : (
          <>
            <Stat label="Buses" value={data?.fleet.totals.total ?? 0} hint={`${data?.fleet.totals.available ?? 0} available`} />
            <Stat
              label="Active transfers"
              value={data?.fleet.activeDeployments ?? 0}
              hint={`${data?.fleet.pendingDeployments ?? 0} awaiting approval`}
            />
            <Stat
              label="Recommendations"
              value={data?.recommendations.length ?? 0}
              hint="Advisory only"
              tone={(data?.recommendations.length ?? 0) > 0 ? "warn" : "default"}
            />
            <Stat label="Stations reporting" value={attention.length} hint="With recent data" />
          </>
        )}
      </div>

      <IntelligenceSection data={data?.intelligence} loading={loading} />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Attention */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Needs attention</h2>
            <Link href="/coordinator/queues" className="text-xs font-semibold underline">
              All stations
            </Link>
          </div>
          {loading ? (
            <Skeleton className="h-48 w-full rounded-2xl" />
          ) : attention.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
              No station demand reported yet.
            </div>
          ) : (
            <div className="space-y-2">
              {attention.map((s) => (
                <AttentionRow key={s.stationId} station={s} />
              ))}
            </div>
          )}
        </section>

        {/* Active deployments */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Active deployments</h2>
            <Link href="/coordinator/deployments" className="text-xs font-semibold underline">
              Manage
            </Link>
          </div>
          {loading ? (
            <Skeleton className="h-48 w-full rounded-2xl" />
          ) : active.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
              No active bus transfers.
            </div>
          ) : (
            <div className="space-y-2">
              {active.map((d) => (
                <ActiveDeploymentRow key={d.id} deployment={d} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Transport availability */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Transport availability</h2>
          <Link href="/coordinator/transport" className="text-xs font-semibold underline">
            Manage providers
          </Link>
        </div>
        <TransportAvailability services={data?.transport ?? []} loading={loading} />
      </section>

      {/* Recommendations */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-ink-muted">
            <Sparkles className="h-3.5 w-3.5" /> Allocation recommendations
          </h2>
          {data && <span className="text-[11px] text-ink-muted">Generated {timeAgo(data.generatedAt)}</span>}
        </div>
        <p className="mb-3 text-xs text-ink-muted">
          Recommendations are advisory and rule-based. A coordinator must approve and dispatch every
          transfer. Donor stations always retain minimum coverage.
        </p>

        {loading ? (
          <Skeleton className="h-40 w-full rounded-2xl" />
        ) : data && data.recommendations.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
            No transfers recommended right now. Demand is either balanced or data is insufficient.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data?.recommendations.map((rec) => (
              <RecommendationCard key={rec.id} rec={rec} onCreated={reload} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const AVAILABILITY_ORDER: Record<string, number> = { UNKNOWN: 0, UNAVAILABLE: 1, LIMITED: 2, AVAILABLE: 3 };

function TransportAvailability({ services, loading }: { services: TransportService[]; loading: boolean }) {
  if (loading) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (services.length === 0) {
    return (
      <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
        No transport providers have listed services yet.
      </div>
    );
  }
  const counts = services.reduce<Record<string, number>>((acc, s) => {
    acc[s.availability] = (acc[s.availability] ?? 0) + 1;
    return acc;
  }, {});
  const sorted = [...services].sort(
    (a, b) =>
      (AVAILABILITY_ORDER[a.availability] ?? 9) - (AVAILABILITY_ORDER[b.availability] ?? 9) ||
      a.providerName.localeCompare(b.providerName)
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Badge tone="success">{counts.AVAILABLE ?? 0} available</Badge>
        <Badge tone="warn">{counts.LIMITED ?? 0} limited</Badge>
        <Badge tone="danger">{counts.UNAVAILABLE ?? 0} unavailable</Badge>
        <Badge tone="outline">{counts.UNKNOWN ?? 0} stale / unknown</Badge>
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        {sorted.slice(0, 6).map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2.5 last:border-b-0">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {s.providerName} · {s.name}
              </p>
              <p className="truncate text-xs text-ink-muted">
                {s.originStationName} → {s.destinationStationName} · {s.vehiclesAvailable} vehicle
                {s.vehiclesAvailable === 1 ? "" : "s"} · {timeAgo(s.statusUpdatedAt)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {s.providerIsDemo && <Badge tone="outline">Demo</Badge>}
              <Badge
                tone={
                  s.availability === "AVAILABLE"
                    ? "success"
                    : s.availability === "LIMITED"
                      ? "warn"
                      : s.availability === "UNAVAILABLE"
                        ? "danger"
                        : "outline"
                }
              >
                {s.availability === "UNKNOWN" ? "Stale" : s.availability.charAt(0) + s.availability.slice(1).toLowerCase()}
              </Badge>
            </div>
          </div>
        ))}
      </div>
      {sorted.length > 6 && <p className="text-[11px] text-ink-muted">+{sorted.length - 6} more services</p>}
    </div>
  );
}

function IntelligenceSection({
  data,
  loading
}: {
  data?: { overview: CoordinationOverviewCounts; recommendations: CoordinationRecommendation[] };
  loading: boolean;
}) {
  if (loading && !data) return <Skeleton className="h-52 w-full rounded-2xl" />;
  const counts = data?.overview;
  const top = data?.recommendations ?? [];
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Intelligence</h2>
        <Link href="/coordinator/recommendations" className="text-xs font-semibold underline">
          All recommendations
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Open"
          value={counts?.open ?? 0}
          hint={`${counts?.critical ?? 0} critical · ${counts?.high ?? 0} high`}
          tone={(counts?.critical ?? 0) > 0 ? "danger" : "default"}
        />
        <Stat label="Stations under pressure" value={counts?.stationsUnderPressure ?? 0} hint="Open recommendations" />
        <Stat
          label="Provider updates"
          value={counts?.providerUpdates ?? 0}
          hint="Stale or missing info"
          tone={(counts?.providerUpdates ?? 0) > 0 ? "warn" : "default"}
        />
        <Stat label="Allocation reviews" value={counts?.allocationReviews ?? 0} hint="Managed fleet only" />
      </div>
      {top.length > 0 && (
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {top.slice(0, 4).map((rec) => (
            <IntelligenceCard key={rec.id} rec={rec} dense href="/coordinator/recommendations" />
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] text-ink-muted">
        ROVA recommends from reported data; it never dispatches vehicles or changes provider availability.
      </p>
    </section>
  );
}

function AttentionRow({ station }: { station: StationDemand }) {  const w = station.waitEstimate;
  const high = w.pointMinutes >= 20 || station.freshness === "STALE";
  return (
    <div className="flex items-center justify-between rounded-xl border border-line bg-white px-3.5 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{station.stationName}</p>
        <p className="text-xs text-ink-muted">
          {station.queueSize} in queue · {station.availableBuses} bus(es) available
        </p>
      </div>
      <div className="flex items-center gap-2">
        <div className="text-right">
          <p className={`text-sm font-bold ${high ? "text-danger" : "text-ink"}`}>
            {w.available ? formatWait(w.minMinutes, w.maxMinutes) : "—"}
          </p>
          <p className="text-[11px] text-ink-muted">{station.ageMinutes} min old</p>
        </div>
        <Badge tone={freshnessTone(station.freshness)}>{freshnessLabel(station.freshness)}</Badge>
      </div>
    </div>
  );
}

function ActiveDeploymentRow({ deployment }: { deployment: Deployment }) {
  const s = deploymentStatus(deployment.status);
  const next = deploymentNextAction[deployment.status];
  return (
    <div className="rounded-xl border border-line bg-white px-3.5 py-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{deployment.vehicleRegistration}</p>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted">
        {deployment.fromStationName} <ArrowRight className="h-3 w-3" /> {deployment.toStationName}
      </p>
      {next && (
        <p className="mt-1.5 text-[11px] text-ink-muted">
          Next: {next.label} · <Link href="/coordinator/deployments" className="underline">manage</Link>
        </p>
      )}
    </div>
  );
}

function RecommendationCard({ rec, onCreated }: { rec: Recommendation; onCreated: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [err, setErr] = useState("");

  async function createTransfer() {
    if (!rec.suggestedVehicleId) return;
    setBusy(true);
    setErr("");
    try {
      await api.deployments.create({
        vehicleId: rec.suggestedVehicleId,
        toStationId: rec.toStationId,
        reason: rec.reason
      });
      setMessage("Transfer proposed. Review and dispatch it in Deployments.");
      onCreated();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not create the transfer.");
    } finally {
      setBusy(false);
    }
  }

  const tone = rec.confidence === "HIGH" ? "success" : rec.confidence === "MEDIUM" ? "warn" : "danger";
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <ArrowRight className="h-4 w-4" />
            {rec.fromStationName} → {rec.toStationName}
          </span>
          <Badge tone={tone}>{rec.confidence} confidence</Badge>
        </div>
        <p className="text-sm text-ink-muted">{rec.reason}</p>

        {rec.warnings.length > 0 && (
          <div className="space-y-1 rounded-lg bg-[#FFF3D9] px-3 py-2 text-[11px] text-warn">
            {rec.warnings.map((w, i) => (
              <p key={i} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
              </p>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-ink-muted">
          <span>Receiver wait ~{rec.receiverWaitMin} min</span>
          <span>Donor wait ~{rec.donorWaitMin} min</span>
        </div>

        {rec.suggestedVehicleRegistration && (
          <p className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Bus className="h-3.5 w-3.5" /> Suggested: {rec.suggestedVehicleRegistration}
          </p>
        )}

        {message && <Alert tone="success">{message}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}

        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={createTransfer}
            loading={busy}
            disabled={!rec.suggestedVehicleId || Boolean(message)}
          >
            <Route className="h-3.5 w-3.5" /> Create transfer
          </Button>
          <Link href="/coordinator/deployments">
            <Button size="sm" variant="ghost">
              View deployments
            </Button>
          </Link>
        </div>
        {!rec.suggestedVehicleId && (
          <p className="text-[11px] text-warn">No available bus at the donor station for this recommendation.</p>
        )}
      </CardBody>
    </Card>
  );
}
