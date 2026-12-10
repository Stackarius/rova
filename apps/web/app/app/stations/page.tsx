"use client";

import {
  ArrowRight,
  Bus,
  Clock,
  Minus,
  Send,
  TrendingDown,
  TrendingUp,
  User,
  X
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { QueueObservation, StationDemand } from "@/lib/types";
import { formatWait, freshnessLabel, timeAgo } from "@/lib/format";
import { Alert, Button, Input, Skeleton, cn } from "@/components/ui";
import { MotionBar, Reveal } from "@/components/motion";

type QueueLevel = "LOW" | "MODERATE" | "HIGH" | "UNKNOWN";
type QueueTrend = "increasing" | "improving" | "steady";

interface StationMeta {
  level: QueueLevel;
  trend: QueueTrend;
  source: string;
  waitLabel: string;
}

const JOURNEY_STEPS = [
  { title: "Active", detail: "Heading to station" },
  { title: "Next", detail: "Waiting" },
  { title: "QR scan", detail: "Boarded" },
  { title: "QR scan", detail: "Arrived" }
];

const SOURCE_LABELS: Record<string, string> = {
  STUDENT: "Student-reported",
  OPERATOR: "Operator-verified",
  COORDINATOR: "Coordinator report",
  ADMIN: "Admin report"
};

export default function StationsPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [demand, stations, observations, tickets] = await Promise.all([
      api.demand.list(),
      api.stations.list(),
      api.queues.list({ limit: 100 }),
      api.tickets.list(10)
    ]);
    return {
      demand: demand.stations,
      stations: stations.stations,
      observations: observations.observations,
      tickets: tickets.tickets
    };
  }, []);

  const [selectedId, setSelectedId] = useState("");
  const [reporting, setReporting] = useState<StationDemand | null>(null);

  const demand = data?.demand ?? [];
  const obsByStation = groupObservations(data?.observations ?? []);
  const sortedStations = [...demand].sort((a, b) => b.queueSize - a.queueSize);
  const maxQueue = Math.max(1, ...demand.map((s) => s.queueSize));
  const selectedStation = demand.find((s) => s.stationId === selectedId) ?? sortedStations[0];
  const selectedMeta = selectedStation ? stationMeta(selectedStation, obsByStation) : undefined;

  const tickets = data?.tickets ?? [];
  const activeTicket = tickets.find((t) => t.status === "ACTIVE" || t.status === "IN_USE");
  const completedTicket = tickets.find((t) => t.status === "REDEEMED");
  const journeyStep =
    activeTicket?.status === "IN_USE" ? 3 : activeTicket ? 1 : completedTicket ? 4 : 0;

  const alerts = buildAlerts(demand, obsByStation);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Queue Intelligence</h1>
            <span className="rounded border border-line bg-white px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-ink-muted">
              Estimates &amp; student reports
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">
            Rider reports paired with operator boarding scans.
          </p>
        </div>
        <Button
          pill
          className="shrink-0"
          disabled={!selectedStation}
          onClick={() => selectedStation && setReporting(selectedStation)}
        >
          Report queue
        </Button>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn’t load queue data">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {loading ? (
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      ) : selectedStation && selectedMeta ? (
        <Reveal>
          <QueueHero
            station={selectedStation}
            meta={selectedMeta}
            journeyStep={journeyStep}
            hasJourney={Boolean(activeTicket || completedTicket)}
            onReport={() => setReporting(selectedStation)}
          />
        </Reveal>
      ) : (
        <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center">
          <p className="font-semibold">No stations available</p>
          <p className="mt-1 text-sm text-ink-muted">
            An administrator needs to add stations before queues can be reported.
          </p>
        </div>
      )}

      <Reveal delay={0.08} className="grid gap-6 xl:grid-cols-[1.7fr_1fr]">
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold tracking-tight">Station Queue Overview</h2>
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
              Low • Moderate • High • Unknown
            </p>
          </div>

          {loading ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[140px] rounded-2xl" />
              ))}
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {sortedStations.map((station) => {
                const meta = stationMeta(station, obsByStation);
                return (
                  <QueueStationCard
                    key={station.stationId}
                    station={station}
                    meta={meta}
                    maxQueue={maxQueue}
                    selected={station.stationId === selectedStation?.stationId}
                    onSelect={() => setSelectedId(station.stationId)}
                  />
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-xl font-bold tracking-tight">Queue Alerts</h2>
          <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-white">
            {alerts.length === 0 ? (
              <p className="p-5 text-sm text-ink-muted">
                No active alerts. Station reports look current.
              </p>
            ) : (
              alerts.map((alert, i) => (
                <div
                  key={`${alert.title}-${i}`}
                  className="flex gap-3 border-t border-line p-4 first:border-t-0"
                >
                  <alert.icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                  <div>
                    <p className="text-sm font-semibold">{alert.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{alert.body}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </Reveal>

      {reporting && (
        <QueueReportModal
          station={reporting}
          stations={demand}
          onClose={() => setReporting(null)}
          onSubmitted={reload}
        />
      )}
    </div>
  );
}

/* --------------------------------- Hero ---------------------------------- */

function QueueHero({
  station,
  meta,
  journeyStep,
  hasJourney,
  onReport
}: {
  station: StationDemand;
  meta: StationMeta;
  journeyStep: number;
  hasJourney: boolean;
  onReport: () => void;
}) {
  const capacity = station.avgCapacity > 0 ? Math.round(station.avgCapacity) : 18;
  const wave1 = Math.min(station.queueSize, capacity);
  const wave2 = Math.max(station.queueSize - capacity, 0);
  const cycles = Math.max(1, Math.ceil(station.queueSize / capacity));
  const loadPct = Math.min(100, Math.round((station.queueSize / (capacity * 2)) * 100));
  const TrendIcon =
    meta.trend === "increasing" ? TrendingUp : meta.trend === "improving" ? TrendingDown : Minus;

  return (
    <div className="rounded-2xl bg-ink p-4 text-white sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/50">
              {meta.level} queue
            </span>
            <span
              className={cn(
                "rounded px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide",
                freshnessBadge(station.freshness, true)
              )}
            >
              {freshnessLabel(station.freshness)}
              {station.hasObservation ? ` • ${timeAgo(stationAge(station.ageMinutes))}` : ""}
            </span>
          </div>

          <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            {station.stationName} Boarding Bay
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-white/45 sm:text-sm">
            {station.hasObservation
              ? `${sourceLabel(meta.source)} estimate (${station.queueSize} waiting)`
              : "No recent rider reports for this station"}
            {station.availableBuses > 0
              ? ` • ${station.availableBuses} shuttle${station.availableBuses === 1 ? "" : "s"} available`
              : ""}
            {station.hasObservation
              ? ` • Last report ${timeAgo(stationAge(station.ageMinutes))}`
              : ""}
          </p>
        </div>

        <div className="flex shrink-0 items-end gap-8">
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/40">
              Est. wait range
            </p>
            <p className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{meta.waitLabel}</p>
          </div>
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/40">
              Trend
            </p>
            <p className="mt-1 flex items-center gap-1 text-sm font-semibold capitalize">
              <TrendIcon className="h-4 w-4" /> {meta.trend}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex w-[120px] flex-col items-center rounded-lg border border-white/10 px-3 py-3">
            <Bus className="h-6 w-6" />
            <p className="mt-2 text-center text-[8px] font-semibold uppercase tracking-wide text-white/45">
              Bay 01 • Next wave
            </p>
          </div>
          <ArrowRight className="h-4 w-4 text-white/40" />
          <div className="flex flex-wrap gap-2">
            <WaveChip label={`Wave 1 (~${wave1})`} active />
            {wave2 > 0 && <WaveChip label={`Wave 2 (~${wave2})`} />}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 text-[9px] font-semibold uppercase tracking-wide text-white/40">
          <span>
            Estimated queue load: {meta.level} ({station.queueSize} passengers)
          </span>
          <span>
            ~{cycles} shuttle {cycles === 1 ? "cycle" : "cycles"}
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-white" style={{ width: `${loadPct}%` }} />
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/40">
            Student queue check-in
          </p>
          <p className="mt-2 text-base font-semibold">Are you joining this queue?</p>
          <p className="mt-0.5 text-xs text-white/40">
            {station.stationName} • You can leave the queue anytime.
          </p>
          <Button variant="inverse" pill fullWidth className="mt-3" onClick={onReport}>
            Confirm: submit queue report
          </Button>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/40">
              Journey status
            </p>
            <p className="text-[10px] text-white/35">
              {hasJourney
                ? "Boarding & drop-off confirmed via operator QR scan"
                : "No active ticket"}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {JOURNEY_STEPS.map((step, i) => {
              const active = journeyStep === i + 1;
              return (
                <div
                  key={step.title}
                  className={cn(
                    "rounded-md border px-2 py-2",
                    active ? "border-white/60 bg-white/5" : "border-white/10"
                  )}
                >
                  <p
                    className={cn(
                      "text-[8px] font-semibold uppercase tracking-wide",
                      active ? "text-white/70" : "text-white/30"
                    )}
                  >
                    {String(i + 1).padStart(2, "0")} {step.title}
                  </p>
                  <p className={cn("mt-0.5 text-[9px]", active ? "text-white" : "text-white/35")}>
                    {step.detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function WaveChip({ label, active }: { label: string; active?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md border px-2.5 py-1.5",
        active ? "border-white/60 bg-white/5" : "border-white/10 bg-white/[0.02]"
      )}
    >
      <span className="flex items-center gap-0.5 text-white/70">
        {[0, 1, 2, 3].map((i) => (
          <User key={i} className="h-3 w-3" />
        ))}
      </span>
      <span className="text-[8px] font-semibold uppercase tracking-wide text-white/50">
        {label}
      </span>
    </div>
  );
}

/* ----------------------------- Station cards ----------------------------- */

function QueueStationCard({
  station,
  meta,
  maxQueue,
  selected,
  onSelect
}: {
  station: StationDemand;
  meta: StationMeta;
  maxQueue: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const barPct = Math.round((station.queueSize / maxQueue) * 100);
  const stale = station.freshness === "STALE" || station.freshness === "NO_DATA";

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "rounded-2xl border-2 bg-white p-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-card",
        selected ? "border-ink" : "border-line hover:border-ink/40"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-base font-bold tracking-tight">{station.stationName}</p>
        <span className="shrink-0 rounded border border-line px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink-muted">
          {meta.level}
        </span>
      </div>

      <MotionBar
        value={station.hasObservation ? barPct : 0}
        className="mt-3 h-1.5 w-full bg-surface-secondary"
        barClassName="bg-ink"
      />

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs text-ink-muted">
          {stale
            ? "Insufficient recent reports"
            : `${station.queueSize} waiting • ${meta.waitLabel}`}
        </p>
        <span
          className={cn(
            "shrink-0 rounded px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide",
            freshnessBadge(station.freshness)
          )}
        >
          {freshnessLabel(station.freshness)}
        </span>
      </div>

      <p className="mt-3 text-[9px] font-semibold uppercase tracking-wide text-ink-muted">
        {stale
          ? station.hasObservation
            ? `Last report ${station.ageMinutes}m ago`
            : "No recent report"
          : `${sourceLabel(meta.source)} • ${meta.trend}`}
      </p>
    </button>
  );
}

/* ------------------------------ Report modal ----------------------------- */

function QueueReportModal({
  station,
  stations,
  onClose,
  onSubmitted
}: {
  station: StationDemand;
  stations: StationDemand[];
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [stationId, setStationId] = useState(station.stationId);
  const [size, setSize] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const queueSize = Number(size);
    if (!Number.isFinite(queueSize) || queueSize < 0) {
      setError("Enter a valid queue size.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await api.queues.create({
        stationId,
        queueSize: Math.floor(queueSize),
        notes: notes.trim() || undefined
      });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not submit report.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <form onSubmit={submit} className="w-full max-w-md rounded-t-[32px] bg-white p-6 sm:rounded-[32px]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
              Rider report
            </p>
            <h2 className="mt-1 text-2xl font-bold">Report queue</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-secondary"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="mt-6 block">
          <span className="mb-2 block text-sm font-semibold">Station</span>
          <select
            value={stationId}
            onChange={(event) => setStationId(event.target.value)}
            className="h-12 w-full rounded-xl border border-line bg-white px-3 text-[15px]"
          >
            {stations.map((item) => (
              <option key={item.stationId} value={item.stationId}>
                {item.stationName}
              </option>
            ))}
          </select>
        </label>

        <div className="mt-4">
          <Input
            label="Current queue size"
            name="queueSize"
            type="number"
            inputMode="numeric"
            min={0}
            required
            value={size}
            onChange={(event) => setSize(event.target.value)}
            placeholder="e.g. 20"
          />
        </div>
        <div className="mt-4">
          <Input
            label="Note (optional)"
            name="notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="e.g. two buses loading"
          />
        </div>
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        <Button type="submit" fullWidth loading={submitting} className="mt-5">
          <Send className="h-4 w-4" /> Submit report
        </Button>
      </form>
    </div>
  );
}

/* -------------------------------- Helpers -------------------------------- */

function groupObservations(list: QueueObservation[]): Map<string, QueueObservation[]> {
  const map = new Map<string, QueueObservation[]>();
  for (const obs of list) {
    const arr = map.get(obs.stationId) ?? [];
    arr.push(obs);
    map.set(obs.stationId, arr);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => new Date(b.observedAt).getTime() - new Date(a.observedAt).getTime());
  }
  return map;
}

function stationMeta(
  station: StationDemand,
  obsByStation: Map<string, QueueObservation[]>
): StationMeta {
  const obs = obsByStation.get(station.stationId) ?? [];
  const latest = obs[0];
  const previous = obs[1];

  let trend: QueueTrend = "steady";
  if (latest && previous) {
    if (latest.queueSize - previous.queueSize > 2) trend = "increasing";
    else if (previous.queueSize - latest.queueSize > 2) trend = "improving";
  }

  const level: QueueLevel = !station.hasObservation
    ? "UNKNOWN"
    : station.queueSize >= 25
      ? "HIGH"
      : station.queueSize >= 12
        ? "MODERATE"
        : "LOW";

  return {
    level,
    trend,
    source: latest?.source ?? "",
    waitLabel: station.waitEstimate.available
      ? formatWait(station.waitEstimate.minMinutes, station.waitEstimate.maxMinutes)
      : "No estimate"
  };
}

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? "Rider-reported";
}

function freshnessBadge(freshness: string, dark = false): string {
  if (freshness === "RECENT") return "bg-primary text-white";
  if (freshness === "AGING")
    return dark ? "bg-white/10 text-white/60" : "bg-surface-secondary text-ink-muted";
  return dark ? "border border-white/20 text-white/50" : "border border-line text-ink-muted";
}

function buildAlerts(
  demand: StationDemand[],
  obsByStation: Map<string, QueueObservation[]>
): Array<{ icon: typeof TrendingUp; title: string; body: string }> {
  const alerts: Array<{ icon: typeof TrendingUp; title: string; body: string }> = [];
  const sorted = [...demand]
    .filter((s) => s.hasObservation)
    .sort((a, b) => b.queueSize - a.queueSize);

  for (const station of sorted) {
    if (alerts.length >= 2) break;
    const meta = stationMeta(station, obsByStation);
    if (meta.trend === "increasing") {
      alerts.push({
        icon: TrendingUp,
        title: "Increasing Queue",
        body: `${station.stationName} estimate rose to ${station.queueSize} waiting (${sourceLabel(meta.source)}, ${timeAgo(stationAge(station.ageMinutes))}).`
      });
    } else if (meta.trend === "improving") {
      alerts.push({
        icon: TrendingDown,
        title: "Improving Conditions",
        body: `${station.stationName} wait is easing after the latest report. Now ${meta.waitLabel}.`
      });
    }
  }

  const outdated = demand.find((s) => s.freshness === "STALE" || !s.hasObservation);
  if (outdated && alerts.length < 3) {
    alerts.push({
      icon: Clock,
      title: "Outdated Report",
      body: outdated.hasObservation
        ? `${outdated.stationName} data is ${freshnessLabel(outdated.freshness).toLowerCase()} (${outdated.ageMinutes}m old). Submit a report when arriving.`
        : `${outdated.stationName} has no recent reports. Submit one when arriving.`
    });
  }

  return alerts;
}

function stationAge(minutes: number): string {
  return new Date(Date.now() - minutes * 60000).toISOString();
}
