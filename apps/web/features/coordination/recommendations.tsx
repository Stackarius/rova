"use client";

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock3,
  MapPin,
  ShieldQuestion,
  Users,
  X
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type {
  CoordinationRecommendation,
  CoordinationType,
  StationPressure
} from "@/lib/types";
import { formatDateTime, timeAgo } from "@/lib/format";
import { Alert, Badge, Button, Skeleton, cn } from "@/components/ui";
import { useEscapeKey } from "@/hooks/use-escape-key";

export const TYPE_LABELS: Record<CoordinationType, string> = {
  INCREASE_CAPACITY: "Capacity",
  REVIEW_VEHICLE_ALLOCATION: "Fleet review",
  INVESTIGATE_SERVICE_DISRUPTION: "Disruption",
  REVIEW_ROUTE_COVERAGE: "Route coverage",
  REQUEST_PROVIDER_UPDATE: "Provider update"
};

export function priorityTone(priority: string): "success" | "danger" | "warn" | "neutral" | "outline" {
  switch (priority) {
    case "CRITICAL":
      return "danger";
    case "HIGH":
      return "warn";
    case "MEDIUM":
      return "success";
    default:
      return "outline";
  }
}

export function statusTone(status: string): "success" | "danger" | "warn" | "neutral" | "outline" {
  switch (status) {
    case "OPEN":
      return "success";
    case "DISMISSED":
      return "neutral";
    case "RESOLVED":
      return "outline";
    case "EXPIRED":
      return "warn";
    default:
      return "outline";
  }
}

const PRIORITY_BORDER: Record<string, string> = {
  CRITICAL: "border-[#EFC2C2]",
  HIGH: "border-[#F0DDB4]",
  MEDIUM: "border-[#D9E3D8]",
  LOW: "border-[#E9EDE5]"
};

export function RecommendationCard({
  rec,
  onOpen,
  href,
  dense = false
}: {
  rec: CoordinationRecommendation;
  onOpen?: () => void;
  href?: string;
  dense?: boolean;
}) {
  const target = rec.affectedStationName || rec.affectedRouteName || rec.affectedProviderName;
  const className = cn(
    "block w-full rounded-[16px] border bg-white p-3.5 text-left transition",
    PRIORITY_BORDER[rec.priority] ?? "border-[#D9E3D8]",
    (onOpen || href) && "hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(23,107,82,0.08)]"
  );
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-[#EAF2ED] text-[#176B52]">
            <Activity className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[#202923]">{rec.title}</p>
            <p className="truncate text-[10px] text-[#647067]">
              {TYPE_LABELS[rec.recommendationType]}
              {target ? ` · ${target}` : ""}
            </p>
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1">
          <Badge tone={priorityTone(rec.priority)}>{rec.priority}</Badge>
        </span>
      </div>

      {!dense && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#647067]">{rec.description}</p>}

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="truncate rounded-[8px] bg-[#F4F2E9] px-2 py-1 text-[10px] font-semibold text-[#176B52]">
          {rec.suggestedAction}
        </span>
        <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-[#647067]">
          {rec.confidenceLevel} · {timeAgo(rec.generatedAt)}
        </span>
      </div>
    </>
  );
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} className={className}>
        {body}
      </button>
    );
  }
  if (href) {
    return (
      <Link href={href} className={className}>
        {body}
      </Link>
    );
  }
  return <div className={className}>{body}</div>;
}

/* ------------------------------ Detail sheet ----------------------------- */

export function RecommendationDetailSheet({
  id,
  initial,
  onClose,
  onChanged
}: {
  id: string;
  initial?: CoordinationRecommendation;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [rec, setRec] = useState<CoordinationRecommendation | null>(initial ?? null);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    api.coordination
      .get(id)
      .then((res) => {
        if (active) setRec(res.recommendation);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : "Could not load the recommendation.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  useEscapeKey(onClose);

  async function act(kind: "dismiss" | "resolve") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res =
        kind === "dismiss"
          ? await api.coordination.dismiss(id, note.trim() || undefined)
          : await api.coordination.resolve(id, note.trim() || undefined);
      setRec(res.recommendation);
      setMessage(kind === "dismiss" ? "Recommendation dismissed." : "Recommendation resolved.");
      setNote("");
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the recommendation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Recommendation details"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[26px] bg-white sm:max-h-[85dvh] sm:rounded-[26px]">
        <div className="flex items-start justify-between gap-3 border-b border-[#E9EDE5] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">Recommendation</p>
            <h2 className="mt-0.5 truncate text-lg font-bold tracking-[-0.02em] text-[#202923]">
              {rec?.title ?? "Loading…"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {loading && <Skeleton className="h-40 rounded-[16px]" />}
          {!loading && !rec && <Alert tone="danger">{error || "Recommendation not found."}</Alert>}
          {rec && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={priorityTone(rec.priority)}>{rec.priority}</Badge>
                <Badge tone={statusTone(rec.status)}>{rec.status}</Badge>
                <Badge tone="neutral">{TYPE_LABELS[rec.recommendationType]}</Badge>
                <Badge tone={rec.confidenceLevel === "HIGH" ? "success" : rec.confidenceLevel === "MEDIUM" ? "warn" : "outline"}>
                  {rec.confidenceLevel} confidence · {rec.confidence}
                </Badge>
              </div>

              <p className="text-sm leading-relaxed text-[#202923]">{rec.description}</p>

              <div className="rounded-[14px] border border-[#D9E3D8] bg-[#EAF2ED] px-4 py-3">
                <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#176B52]">Suggested action</p>
                <p className="mt-1 text-sm font-semibold text-[#202923]">{rec.suggestedAction}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Meta label="Affected station" value={rec.affectedStationName} />
                <Meta label="Affected route" value={rec.affectedRouteName} />
                <Meta label="Affected provider" value={rec.affectedProviderName} />
                <Meta label="Generated" value={formatDateTime(rec.generatedAt)} />
                <Meta label="Updated" value={formatDateTime(rec.updatedAt)} />
                <Meta label="Expires" value={rec.expiresAt ? formatDateTime(rec.expiresAt) : "Not set"} />
              </div>

              {rec.affectedStationId && <PressurePanel stationId={rec.affectedStationId} />}

              <EvidenceView rec={rec} />

              {rec.statusNote && (
                <div className="rounded-[12px] border border-[#D9E3D8] px-3 py-2 text-xs text-[#647067]">
                  <span className="font-bold text-[#202923]">Coordinator note:</span> {rec.statusNote}
                </div>
              )}

              {rec.status === "OPEN" && (
                <div className="rounded-[14px] border border-[#D9E3D8] p-3">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-bold text-[#202923]">Note (optional)</span>
                    <input
                      value={note}
                      maxLength={300}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Why are you dismissing or resolving this?"
                      className="h-10 w-full rounded-[10px] border border-[#D9E3D8] px-3 text-sm"
                    />
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button size="sm" variant="secondary" onClick={() => act("dismiss")} loading={busy}>
                      Dismiss
                    </Button>
                    <Button size="sm" onClick={() => act("resolve")} loading={busy}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                    </Button>
                  </div>
                </div>
              )}

              {message && <Alert tone="success">{message}</Alert>}
              {error && <Alert tone="danger">{error}</Alert>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="rounded-[10px] border border-[#E9EDE5] px-2.5 py-2">
      <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#647067]">{label}</p>
      <p className="mt-0.5 truncate text-[11px] font-bold text-[#202923]">{value}</p>
    </div>
  );
}

function EvidenceView({ rec }: { rec: CoordinationRecommendation }) {
  const ev = rec.evidence;
  const metrics: Array<[string, string | undefined]> = [
    ["Queue size", ev.queueSize != null ? String(ev.queueSize) : undefined],
    ["Reported size", ev.reportedQueueSize != null ? String(ev.reportedQueueSize) : undefined],
    ["Active check-ins", ev.activeCheckIns != null ? String(ev.activeCheckIns) : undefined],
    ["Trend", ev.queueTrend],
    ["Est. wait", ev.waitAvailable && ev.waitMinutes != null ? `${ev.waitMinutes} min` : undefined],
    ["Arrivals/min", ev.arrivalsPerMinute != null ? ev.arrivalsPerMinute.toFixed(2) : undefined],
    ["Boardings/hr", ev.boardingsLastHour != null ? String(ev.boardingsLastHour) : undefined],
    ["Managed vehicles", ev.availableVehicles != null ? String(ev.availableVehicles) : undefined],
    ["Managed capacity", ev.managedCapacity != null ? String(ev.managedCapacity) : undefined],
    ["Observation", ev.observationFreshness],
    ["Observed", ev.observationAgeMinutes != null ? `${ev.observationAgeMinutes} min ago` : undefined],
    ["Report source", ev.observationSource],
    ["Donor station", ev.donorStationName],
    ["Receiver wait", ev.receiverWaitMinutes != null ? `${ev.receiverWaitMinutes} min` : undefined],
    ["Donor wait", ev.donorWaitMinutes != null ? `${ev.donorWaitMinutes} min` : undefined],
    ["Suggested vehicle", ev.suggestedVehicleRegistration],
    ["Service", ev.serviceName],
    ["Provider", ev.providerName],
    ["Service state", ev.serviceAvailability],
    ["Service freshness", ev.serviceFreshness],
    ["Previous state", ev.previousStatus],
    ["Unavailable reports", ev.unavailableReports != null ? String(ev.unavailableReports) : undefined],
    ["Stale services", ev.staleServices != null ? `${ev.staleServices} of ${ev.totalServices ?? "?"}` : undefined],
    ["Missing status", ev.missingStatus != null ? String(ev.missingStatus) : undefined],
    ["Missing capacity", ev.missingCapacity != null ? String(ev.missingCapacity) : undefined],
    ["Route", ev.routeName],
    ["Origin queue", ev.originQueueSize != null ? String(ev.originQueueSize) : undefined],
    ["Destination queue", ev.destinationQueueSize != null ? String(ev.destinationQueueSize) : undefined],
    ["Matching services", ev.matchingServices != null ? String(ev.matchingServices) : undefined],
    ["Available services", ev.availableServices != null ? String(ev.availableServices) : undefined]
  ].filter(([, value]) => value !== undefined && value !== "") as Array<[string, string]>;

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#647067]">Why ROVA suggested this</p>
        <ul className="space-y-1">
          {(ev.confidenceReasons ?? ["Rule conditions were met."]).map((reason, i) => (
            <li key={i} className="flex items-start gap-1.5 text-xs text-[#202923]">
              <ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-[#176B52]" /> {reason}
            </li>
          ))}
        </ul>
      </div>

      {metrics.length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#647067]">Evidence</p>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
            {metrics.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[8px] font-bold uppercase tracking-wide text-[#647067]">{label}</dt>
                <dd className="truncate text-[11px] font-semibold text-[#202923]">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {(ev.dataSources ?? []).length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#647067]">Data sources</p>
          <div className="flex flex-wrap gap-1">
            {(ev.dataSources ?? []).map((source) => (
              <span key={source} className="rounded-full bg-[#E9EDE5] px-2 py-0.5 text-[9px] font-semibold text-[#647067]">
                {source}
              </span>
            ))}
          </div>
        </div>
      )}

      {(ev.limitations ?? []).length > 0 && (
        <div className="rounded-[12px] bg-[#FFF3D9] px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#A9650B]">
            <AlertTriangle className="h-3 w-3" /> Evidence limitations
          </p>
          <ul className="mt-1 space-y-0.5">
            {(ev.limitations ?? []).map((limitation, i) => (
              <li key={i} className="text-[11px] leading-relaxed text-[#7A4A08]">
                {limitation}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Pressure -------------------------------- */

export function PressurePanel({ stationId }: { stationId: string }) {
  const [pressure, setPressure] = useState<StationPressure | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.coordination
      .stationPressure(stationId)
      .then((res) => {
        if (active) setPressure(res.pressure);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : "Could not load station pressure.");
      });
    return () => {
      active = false;
    };
  }, [stationId]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!pressure) return <Skeleton className="h-24 rounded-[14px]" />;

  const bandTone =
    pressure.band === "CRITICAL" ? "danger" : pressure.band === "HIGH" ? "warn" : pressure.band === "MODERATE" ? "success" : "outline";

  return (
    <div className="rounded-[14px] border border-[#D9E3D8] bg-[#F4F2E9] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-[#202923]">
          <MapPin className="h-3.5 w-3.5 text-[#176B52]" /> {pressure.stationName} pressure
        </p>
        <Badge tone={bandTone}>{pressure.band}</Badge>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <PressureMetric icon={Users} label="Queue" value={`${pressure.queueSize}`} />
        <PressureMetric
          icon={Clock3}
          label="Wait"
          value={pressure.waitEstimate.available ? `~${pressure.waitEstimate.pointMinutes}m` : "n/a"}
        />
        <PressureMetric icon={Bus} label="Vehicles" value={`${pressure.availableManagedVehicles}`} />
        <PressureMetric icon={Activity} label="Band" value={pressure.activity.toLowerCase()} />
        <PressureMetric icon={ShieldQuestion} label="Freshness" value={pressure.freshness.toLowerCase()} />
        <PressureMetric icon={Users} label="Services" value={`${pressure.services.length}`} />
      </div>
      <p className="mt-2 text-[10px] text-[#647067]">
        Confidence {pressure.confidenceLevel} ({pressure.confidenceScore}) · {pressure.confidenceReasons.join("; ")}
      </p>
      {pressure.limitations.length > 0 && (
        <p className="mt-1 text-[10px] font-medium text-[#A9650B]">{pressure.limitations.join(" · ")}</p>
      )}
      <Link
        href={`/coordinator/queues`}
        className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#176B52]"
      >
        Open station operations <ArrowRight className="h-3 w-3" />
      </Link>
    </div>
  );
}

function PressureMetric({
  icon: Icon,
  label,
  value
}: {
  icon: typeof Users;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-[8px] bg-white px-2 py-1.5">
      <p className="flex items-center gap-1 text-[7px] font-bold uppercase tracking-wide text-[#647067]">
        <Icon className="h-2.5 w-2.5" /> {label}
      </p>
      <p className="truncate text-[11px] font-bold capitalize text-[#202923]">{value}</p>
    </div>
  );
}
