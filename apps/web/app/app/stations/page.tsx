"use client";

import {
  ArrowRight,
  Bus,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Minus,
  RefreshCw,
  Send,
  Share2,
  TrendingDown,
  TrendingUp,
  X
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError, streamQueueEvents } from "@/lib/api";
import type { QueueHistoryEntry, QueueLive, QueueMe, QueueObservation, StationDemand } from "@/lib/types";
import { formatWait, freshnessLabel, timeAgo } from "@/lib/format";
import { Alert, Input, Skeleton, cn } from "@/components/ui";
import { QueueCardSheet } from "@/features/queue-card/queue-card";
import { useEscapeKey } from "@/hooks/use-escape-key";

type QueueTrend = "increasing" | "improving" | "steady";

interface StationMeta {
  trend: QueueTrend;
  source: string;
}

const SOURCE_LABELS: Record<string, string> = {
  STUDENT: "Student-reported",
  OPERATOR: "Operator-verified",
  COORDINATOR: "Coordinator report",
  ADMIN: "Admin report"
};

// Shared type scale for this screen: 11px labels, 13-14px body, one big number.
const LABEL = "text-[11px] font-semibold uppercase tracking-[0.08em] text-[#647067]";
const CARD = "rounded-2xl border border-[#D9E3D8] bg-white";
const PRIMARY =
  "h-11 rounded-full bg-[#176B52] text-sm font-semibold text-white disabled:bg-[#9AA79F]";
const SECONDARY =
  "h-11 rounded-full border border-[#D9E3D8] bg-white text-sm font-semibold text-[#202923]";

export default function StationsPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [demand, observations] = await Promise.all([
      api.demand.list(),
      api.queues.list({ limit: 100 })
    ]);
    return { demand: demand.stations, observations: observations.observations };
  }, [], { cacheKey: "stations" });

  const [selectedId, setSelectedId] = useState("");
  const [reporting, setReporting] = useState<StationDemand | null>(null);

  const demand = data?.demand ?? [];
  const obsByStation = groupObservations(data?.observations ?? []);
  const byBusiest = [...demand].sort((a, b) => b.queueSize - a.queueSize);
  const selectedStation = demand.find((s) => s.stationId === selectedId) ?? byBusiest[0];
  const selectedSource = selectedStation
    ? stationMeta(selectedStation.stationId, obsByStation).source
    : "";

  const [queueLive, setQueueLive] = useState<QueueLive | null>(null);
  const [queueMe, setQueueMe] = useState<QueueMe | null>(null);
  const [joinConfirm, setJoinConfirm] = useState(false);
  const [queueActionError, setQueueActionError] = useState("");
  const [queueActionLoading, setQueueActionLoading] = useState(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardHistory, setCardHistory] = useState<QueueHistoryEntry | null>(null);
  const [queueHistory, setQueueHistory] = useState<QueueHistoryEntry[]>([]);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [streaming, setStreaming] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.queues.history(5);
      setQueueHistory(res.history);
    } catch {
      // History is a convenience; the live queue keeps working without it.
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // When a check-in ends (left, boarded or expired) move it into history so the
  // queue card can still be created afterwards.
  const wasQueued = useRef(false);
  useEffect(() => {
    if (queueMe?.active) {
      wasQueued.current = true;
    } else if (wasQueued.current) {
      wasQueued.current = false;
      loadHistory();
    }
  }, [queueMe, loadHistory]);

  // A queue link selects its station, so a shared link opens the right queue.
  useEffect(() => {
    const stationId = new URLSearchParams(window.location.search).get("station");
    if (stationId) setSelectedId(stationId);
  }, []);

  const selectedStationId = selectedStation?.stationId;

  // Keep the address bar shareable: it always names the selected station.
  useEffect(() => {
    if (!selectedStationId) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("station") === selectedStationId) return;
    url.searchParams.set("station", selectedStationId);
    window.history.replaceState(null, "", url.toString());
  }, [selectedStationId]);

  const refreshQueue = useCallback(async () => {
    if (!selectedStationId) return;
    try {
      const [live, me] = await Promise.all([
        api.queues.live(selectedStationId),
        api.queues.me(selectedStationId)
      ]);
      // Poll/SSE refreshes only re-render when something actually changed.
      setQueueLive((prev) => (JSON.stringify(prev) === JSON.stringify(live.queue) ? prev : live.queue));
      setQueueMe((prev) => (JSON.stringify(prev) === JSON.stringify(me.me) ? prev : me.me));
      setLastUpdated(Date.now());
      setQueueActionError("");
    } catch (err) {
      setQueueActionError(err instanceof ApiError ? err.message : "Could not refresh queue position.");
    }
  }, [selectedStationId]);

  useEffect(() => {
    if (!selectedStationId) return;
    refreshQueue();
    // Fallback poll; the SSE stream below triggers instant refreshes.
    const timer = window.setInterval(refreshQueue, 30000);
    return () => window.clearInterval(timer);
  }, [selectedStationId, refreshQueue]);

  useEffect(() => {
    if (!selectedStationId) return;
    const controller = new AbortController();
    streamQueueEvents(selectedStationId, refreshQueue, controller.signal, () => setStreaming(true)).catch(() => {});
    return () => {
      controller.abort();
      setStreaming(false);
    };
  }, [selectedStationId, refreshQueue]);

  async function joinQueue() {
    if (!selectedStation) return;
    setQueueActionLoading(true);
    setQueueActionError("");
    try {
      await api.queues.join(selectedStation.stationId);
      setJoinConfirm(false);
      const [live, me] = await Promise.all([
        api.queues.live(selectedStation.stationId),
        api.queues.me(selectedStation.stationId)
      ]);
      setQueueLive((prev) => (JSON.stringify(prev) === JSON.stringify(live.queue) ? prev : live.queue));
      setQueueMe((prev) => (JSON.stringify(prev) === JSON.stringify(me.me) ? prev : me.me));
    } catch (err) {
      setQueueActionError(err instanceof ApiError ? err.message : "Could not join the queue.");
    } finally {
      setQueueActionLoading(false);
    }
  }

  async function leaveQueue() {
    if (!selectedStation) return;
    setQueueActionLoading(true);
    setQueueActionError("");
    try {
      await api.queues.leave(selectedStation.stationId);
      setQueueMe({ active: false, status: "NOT_CHECKED_IN" });
      const live = await api.queues.live(selectedStation.stationId);
      setQueueLive(live.queue);
    } catch (err) {
      setQueueActionError(err instanceof ApiError ? err.message : "Could not leave the queue.");
    } finally {
      setQueueActionLoading(false);
    }
  }

  async function renewQueue() {
    if (!selectedStation) return;
    setQueueActionLoading(true);
    setQueueActionError("");
    try {
      await api.queues.renew(selectedStation.stationId);
      const me = await api.queues.me(selectedStation.stationId);
      setQueueMe(me.me);
    } catch (err) {
      setQueueActionError(err instanceof ApiError ? err.message : "Could not renew your queue check-in.");
    } finally {
      setQueueActionLoading(false);
    }
  }

  const alerts = buildAlerts(demand, obsByStation);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Queue</h1>
        <p className="mt-1 max-w-[520px] text-sm leading-relaxed text-[#647067]">
          Live line estimates per station, built from reports and check-ins.
        </p>
      </header>

      {error && (
        <Alert tone="danger" title="Couldn’t load queue data">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-[260px] w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      ) : selectedStation ? (
        <QueuePanel
          station={selectedStation}
          source={selectedSource}
          stations={byBusiest}
          onStationChange={setSelectedId}
          live={queueLive}
          me={queueMe}
          loading={queueActionLoading}
          error={queueActionError}
          onJoin={() => setJoinConfirm(true)}
          onLeave={leaveQueue}
          onRenew={renewQueue}
          onCorrect={() => setCorrectionOpen(true)}
          onReport={() => setReporting(selectedStation)}
          onShare={() => {
            setCardHistory(null);
            setCardOpen(true);
          }}
          updatedAt={lastUpdated}
          streaming={streaming}
          onRefresh={refreshQueue}
        />
      ) : (
        <div className={cn(CARD, "px-6 py-10 text-center")}>
          <Bus className="mx-auto h-6 w-6 text-[#647067]" aria-hidden />
          <p className="mt-3 text-sm font-semibold text-[#202923]">No stations available</p>
          <p className="mt-1 text-sm text-[#647067]">
            An administrator needs to add stations before queues can be reported.
          </p>
        </div>
      )}

      {!loading && demand.length > 0 && <QueueAlerts alerts={alerts} />}

      {queueHistory.length > 0 && (
        <QueueHistoryPanel
          entries={queueHistory}
          onShare={(entry) => {
            setCardHistory(entry);
            setCardOpen(true);
          }}
        />
      )}

      <p className="pb-2 text-xs leading-relaxed text-[#647067]">
        Positions are estimates from check-ins and reports, not physical tracking. Confirm at the
        boarding point.
      </p>

      {(selectedStation || cardHistory) && (
        <QueueCardSheet
          open={cardOpen}
          onClose={() => {
            setCardOpen(false);
            setCardHistory(null);
          }}
          stationName={cardHistory?.stationName ?? selectedStation?.stationName ?? ""}
          live={cardHistory ? null : queueLive}
          me={cardHistory ? null : queueMe}
          history={cardHistory}
          queueUrl={queueLink(cardHistory?.stationId ?? selectedStation?.stationId)}
        />
      )}

      {joinConfirm && selectedStation && (
        <JoinQueueModal
          stationName={selectedStation.stationName}
          starting={(queueLive?.estimatedQueueSize ?? 0) === 0}
          loading={queueActionLoading}
          onClose={() => setJoinConfirm(false)}
          onConfirm={joinQueue}
        />
      )}

      {correctionOpen && selectedStation && queueMe?.active && queueMe.checkInId && (
        <PositionCorrectionModal
          stationName={selectedStation.stationName}
          checkInId={queueMe.checkInId}
          currentPosition={queueMe.estimatedPosition ?? 1}
          activeCount={queueLive?.estimatedQueueSize ?? 1}
          onClose={() => setCorrectionOpen(false)}
          onCorrected={async () => {
            setCorrectionOpen(false);
            const [live, me] = await Promise.all([
              api.queues.live(selectedStation.stationId),
              api.queues.me(selectedStation.stationId)
            ]);
            setQueueLive(live.queue);
            setQueueMe(me.me);
          }}
        />
      )}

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

/* ------------------------------ Live queue ------------------------------- */

function QueuePanel({
  station,
  source,
  stations,
  onStationChange,
  live,
  me,
  loading,
  error,
  onJoin,
  onLeave,
  onRenew,
  onCorrect,
  onReport,
  onShare,
  updatedAt,
  streaming,
  onRefresh
}: {
  station: StationDemand;
  source: string;
  stations: StationDemand[];
  onStationChange: (stationId: string) => void;
  live: QueueLive | null;
  me: QueueMe | null;
  loading: boolean;
  error: string;
  onJoin: () => void;
  onLeave: () => void;
  onRenew: () => void;
  onCorrect: () => void;
  onReport: () => void;
  onShare: () => void;
  updatedAt: number | null;
  streaming: boolean;
  onRefresh: () => void;
}) {
  const queueSize = live?.estimatedQueueSize ?? station.queueSize;
  const activity = live?.activity ?? "STABLE";
  const wait = live?.waitEstimate ?? station.waitEstimate;
  const lengthMin = live?.queueLengthMinMetres;
  const lengthMax = live?.queueLengthMaxMetres;
  const currentPosition = me?.active ? me.estimatedPosition : undefined;
  const peopleAhead = me?.active ? me.peopleAhead : undefined;
  const expiresInMin =
    me?.active && me.expiresAt
      ? Math.round((new Date(me.expiresAt).getTime() - Date.now()) / 60000)
      : null;
  const expiringSoon = expiresInMin != null && expiresInMin <= 5;

  const trendLabel = activity === "GROWING" ? "Growing" : activity === "SHRINKING" ? "Shrinking" : "Steady";
  const TrendIcon = activity === "GROWING" ? TrendingUp : activity === "SHRINKING" ? TrendingDown : Minus;
  const waitLabel = wait.available ? formatWait(wait.minMinutes, wait.maxMinutes) : "Not enough data";

  return (
    <section className={cn(CARD, "overflow-hidden")}>
      <div className="border-b border-[#E9EDE5] px-4 py-3 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Station</span>
            <select
              value={station.stationId}
              onChange={(event) => onStationChange(event.target.value)}
              className="w-full cursor-pointer appearance-none truncate border-0 bg-transparent py-0 pl-0 pr-7 text-base font-semibold text-[#202923] outline-none"
            >
              {stations.map((item) => (
                <option key={item.stationId} value={item.stationId}>
                  {item.stationName}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-1 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647067]"
              aria-hidden
            />
          </label>
          <div className="flex shrink-0 items-center gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#647067]">
              <span className={cn("h-1.5 w-1.5 rounded-full", streaming ? "bg-[#16804A]" : "bg-[#A9650B]")} />
              {streaming ? "Live" : "Reconnecting"}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh queue"
              className="grid h-9 w-9 place-items-center rounded-full border border-[#D9E3D8] text-[#647067] transition-colors hover:border-[#B8D96B] hover:text-[#176B52]"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden />
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs text-[#647067]">
          {station.hasObservation ? `${sourceLabel(source)} · ${ageLabel(station.ageMinutes)}` : "No recent reports"}
          {" · "}
          {updatedLabel(updatedAt)}
        </p>
      </div>

      <div className="px-4 py-4 sm:px-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className={LABEL}>In line now</p>
            <p className="mt-1 text-4xl font-bold leading-none tracking-[-0.04em] text-[#202923] tabular-nums">
              {queueSize}
            </p>
            <p className="mt-1 text-xs text-[#647067]">
              {queueSize === 0 ? "Queue is empty" : `${queueSize === 1 ? "person" : "people"} waiting`}
            </p>
          </div>
          <div className="text-right">
            <p className={LABEL}>Est. wait</p>
            <p className="mt-1 text-lg font-semibold text-[#202923]">{waitLabel}</p>
            <p className="mt-0.5 text-xs text-[#647067]">
              {wait.available ? `${wait.confidence} confidence` : "Waiting for data"}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Fact
            label="Queue length"
            value={lengthMin != null ? `~${lengthMin.toFixed(1)}–${(lengthMax ?? lengthMin).toFixed(1)} m` : "Estimating"}
          />
          <Fact label="Trend" value={trendLabel} icon={<TrendIcon className="h-3.5 w-3.5" aria-hidden />} />
        </div>

        {me?.active ? (
          <div className="mt-4 rounded-xl bg-[#F4F2E9] p-4">
            <div className="flex items-center justify-between gap-2">
              <p className={LABEL}>Your spot</p>
              {expiresInMin != null && (
                <p className={cn("text-xs font-medium", expiringSoon ? "text-[#A9650B]" : "text-[#647067]")}>
                  {expiresInMin > 0 ? `Expires in ${expiresInMin} min` : "Expired - renew or rejoin"}
                </p>
              )}
            </div>
            <p className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[#202923]">
              #{currentPosition} <span className="text-sm font-medium text-[#647067]">of ~{queueSize}</span>
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Fact label="Ahead of you" value={`${peopleAhead ?? 0}`} />
              <Fact
                label="To the front"
                value={
                  me.distanceMinMetres != null
                    ? `~${me.distanceMinMetres.toFixed(1)}–${(me.distanceMaxMetres ?? me.distanceMinMetres).toFixed(1)} m`
                    : "Estimating"
                }
              />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button type="button" onClick={onRenew} disabled={loading} className={SECONDARY}>
                Renew
              </button>
              <button type="button" onClick={onCorrect} className={SECONDARY}>
                Correct
              </button>
              <button
                type="button"
                onClick={onLeave}
                disabled={loading}
                className="h-11 rounded-full border border-[#EFC2C2] bg-white text-sm font-semibold text-[#C43D3D]"
              >
                Leave
              </button>
            </div>
            <button
              type="button"
              onClick={onShare}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#EAF2ED] text-sm font-semibold text-[#176B52]"
            >
              <Share2 className="h-4 w-4" aria-hidden /> Share queue card
            </button>
            <p className="mt-3 text-xs leading-relaxed text-[#647067]">
              About {(me.spacingMetres ?? live?.spacingMetres ?? 0.8).toFixed(1)} m between riders
              {live?.spacingCalibrated ? `, from ${live.boardingsLastHour} recent boardings` : ""}.
            </p>
          </div>
        ) : (
          <div className="mt-4">
            <button type="button" onClick={onJoin} className={cn(PRIMARY, "flex w-full items-center justify-between px-5")}>
              {queueSize > 0 ? "Join this queue" : "Start this queue"}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
            <p className="mt-2 text-xs leading-relaxed text-[#647067]">
              Only join if you are physically at this station and in the line.
              {queueSize === 0 ? " Starting opens the queue and puts you first." : ""}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onReport}
          className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#D9E3D8] text-xs font-semibold text-[#176B52] transition-colors hover:border-[#B8D96B] hover:bg-[#EAF2ED]"
        >
          <Send className="h-3.5 w-3.5" aria-hidden /> Report what you see
        </button>

        {error && <p className="mt-3 text-sm font-medium text-[#C43D3D]">{error}</p>}
      </div>
    </section>
  );
}

function Fact({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[#E9EDE5] bg-white px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#647067]">{label}</p>
      <p className="mt-0.5 flex items-center gap-1 text-[13px] font-semibold text-[#202923]">
        {icon}
        {value}
      </p>
    </div>
  );
}

/* -------------------------------- Alerts --------------------------------- */

function QueueAlerts({
  alerts
}: {
  alerts: Array<{ icon: typeof TrendingUp; title: string; body: string }>;
}) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-[#202923]">Alerts</h2>
      <div className="mt-2 space-y-2">
        {alerts.length === 0 ? (
          <div className={cn(CARD, "flex items-center gap-3 px-4 py-3")}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#E8F5EC] text-[#16804A]">
              <Check className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold text-[#202923]">Conditions look steady</p>
              <p className="text-xs text-[#647067]">No urgent station alerts right now.</p>
            </div>
          </div>
        ) : (
          alerts.slice(0, 3).map((alert, index) => (
            <div key={`${alert.title}-${index}`} className={cn(CARD, "flex gap-3 px-4 py-3")}>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#EAF2ED] text-[#176B52]">
                <alert.icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#202923]">{alert.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#647067]">{alert.body}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

/* -------------------------------- History -------------------------------- */

const HISTORY_STATUS: Record<string, { label: string; tone: string }> = {
  LEFT: { label: "Left", tone: "bg-[#E9EDE5] text-[#647067]" },
  BOARDED: { label: "Boarded", tone: "bg-[#E8F5EC] text-[#16804A]" },
  EXPIRED: { label: "Expired", tone: "bg-[#FFF3D9] text-[#8A5209]" }
};

function QueueHistoryPanel({
  entries,
  onShare
}: {
  entries: QueueHistoryEntry[];
  onShare: (entry: QueueHistoryEntry) => void;
}) {
  const [copiedId, setCopiedId] = useState("");

  async function copyLink(entry: QueueHistoryEntry) {
    const link = queueLink(entry.stationId);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(entry.checkInId);
      window.setTimeout(() => setCopiedId(""), 2000);
    } catch {
      // Clipboard unavailable; nothing else to do.
    }
  }

  return (
    <section className={cn(CARD, "overflow-hidden")}>
      <div className="border-b border-[#E9EDE5] px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold text-[#202923]">Your last queues</h2>
        <p className="mt-0.5 text-xs text-[#647067]">Share the card or link, even after you leave.</p>
      </div>
      <ul className="divide-y divide-[#E9EDE5]">
        {entries.map((entry) => {
          const status = HISTORY_STATUS[entry.status] ?? HISTORY_STATUS.LEFT;
          const minutes = Math.max(
            0,
            Math.round((new Date(entry.endedAt).getTime() - new Date(entry.joinedAt).getTime()) / 60000)
          );
          return (
            <li key={entry.checkInId} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-semibold text-[#202923]">
                  <span className="truncate">{entry.stationName}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", status.tone)}>
                    {status.label}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-[#647067]">
                  {timeAgo(entry.endedAt)} · {minutes} min in line · #{entry.position} of ~{entry.queueSize}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  onClick={() => onShare(entry)}
                  aria-label={`Share queue card for ${entry.stationName}`}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-[#EAF2ED] px-3 text-xs font-semibold text-[#176B52]"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden /> Card
                </button>
                <button
                  type="button"
                  onClick={() => copyLink(entry)}
                  aria-label={`Copy queue link for ${entry.stationName}`}
                  className="flex h-9 items-center gap-1.5 rounded-full border border-[#D9E3D8] px-3 text-xs font-semibold text-[#647067]"
                >
                  {copiedId === entry.checkInId ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                  {copiedId === entry.checkInId ? "Copied" : "Link"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* -------------------------------- Modals --------------------------------- */

function ModalShell({
  label,
  onClose,
  children
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEscapeKey(onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-[calc(var(--safe-bottom)+20px)] pt-3 sm:rounded-[28px] sm:pb-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#D9E3D8]" />
        {children}
      </div>
    </div>
  );
}

function JoinQueueModal({
  stationName,
  starting,
  loading,
  onClose,
  onConfirm
}: {
  stationName: string;
  starting: boolean;
  loading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ModalShell label="Confirm queue join" onClose={onClose}>
      <div className="mt-4 flex items-start justify-between gap-3">
        <h2 className="text-xl font-bold tracking-[-0.03em] text-[#202923]">
          {starting ? `Start the queue at ${stationName}?` : `Join ${stationName}?`}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-[#647067]">
        {starting
          ? "No one is checked in yet. Confirm you are physically at this station - you will be first and others can join behind you."
          : "Confirm you are physically at this station and joining the line. Your position is an estimate, not exact tracking."}
      </p>
      <button
        type="button"
        onClick={onConfirm}
        disabled={loading}
        className={cn(PRIMARY, "mt-5 flex w-full items-center justify-between px-5")}
      >
        {loading ? "Joining…" : starting ? "I am starting this queue" : "I am joining this queue"}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </button>
    </ModalShell>
  );
}

function PositionCorrectionModal({
  stationName,
  checkInId,
  currentPosition,
  activeCount,
  onClose,
  onCorrected
}: {
  stationName: string;
  checkInId: string;
  currentPosition: number;
  activeCount: number;
  onClose: () => void;
  onCorrected: () => void;
}) {
  const [position, setPosition] = useState(currentPosition);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const count = Math.max(1, activeCount);

  async function submit() {
    setSubmitting(true);
    setError("");
    try {
      await api.queues.correctPosition(checkInId, position);
      onCorrected();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update your position.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalShell label="Correct queue position" onClose={onClose}>
      <div className="mt-4 flex items-start justify-between gap-3">
        <h2 className="text-xl font-bold tracking-[-0.03em] text-[#202923]">Where are you in line?</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-[#647067]">
        Adjust your estimated place at {stationName}. This only changes your estimate and is limited
        to the active queue.
      </p>
      <label className="mt-5 block">
        <span className="mb-1.5 block text-xs font-semibold text-[#202923]">Estimated position</span>
        <Input
          name="queuePosition"
          type="number"
          min={1}
          max={count}
          value={String(position)}
          onChange={(event) => setPosition(Math.max(1, Math.min(count, Number(event.target.value) || 1)))}
        />
      </label>
      {error && <p className="mt-3 text-sm font-medium text-[#C43D3D]">{error}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={submitting}
        className={cn(PRIMARY, "mt-5 w-full")}
      >
        {submitting ? "Updating…" : "Update estimated position"}
      </button>
    </ModalShell>
  );
}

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
    <ModalShell label="Report queue" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="mt-4 flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-[-0.03em] text-[#202923]">Report queue</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p className="mt-1 text-sm text-[#647067]">What you see at the station helps everyone behind you.</p>

        <label className="mt-5 block">
          <span className="mb-1.5 block text-xs font-semibold text-[#202923]">Station</span>
          <select
            value={stationId}
            onChange={(event) => setStationId(event.target.value)}
            className="h-12 w-full rounded-xl border border-[#D9E3D8] bg-white px-3 text-sm text-[#202923]"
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
        {error && <p className="mt-3 text-sm font-medium text-[#C43D3D]">{error}</p>}
        <button type="submit" disabled={submitting} className={cn(PRIMARY, "mt-5 flex w-full items-center justify-center gap-2")}>
          <Send className="h-4 w-4" aria-hidden /> {submitting ? "Submitting…" : "Submit report"}
        </button>
      </form>
    </ModalShell>
  );
}

/* -------------------------------- Helpers -------------------------------- */

function queueLink(stationId?: string): string | undefined {
  if (!stationId || typeof window === "undefined") return undefined;
  return `${window.location.origin}/app/stations?station=${stationId}`;
}

function updatedLabel(updatedAt: number | null): string {
  if (!updatedAt) return "waiting for data";
  const seconds = Math.round((Date.now() - updatedAt) / 1000);
  if (seconds < 30) return "updated just now";
  if (seconds < 3600) return `updated ${Math.round(seconds / 60)}m ago`;
  return `updated ${Math.round(seconds / 3600)}h ago`;
}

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
  stationId: string,
  obsByStation: Map<string, QueueObservation[]>
): StationMeta {
  const obs = obsByStation.get(stationId) ?? [];
  const latest = obs[0];
  const previous = obs[1];

  let trend: QueueTrend = "steady";
  if (latest && previous) {
    if (latest.queueSize - previous.queueSize > 2) trend = "increasing";
    else if (previous.queueSize - latest.queueSize > 2) trend = "improving";
  }

  return { trend, source: latest?.source ?? "" };
}

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? "Rider-reported";
}

function buildAlerts(
  demand: StationDemand[],
  obsByStation: Map<string, QueueObservation[]>
): Array<{ icon: typeof TrendingUp; title: string; body: string }> {
  const alerts: Array<{ icon: typeof TrendingUp; title: string; body: string }> = [];
  const sorted = [...demand].filter((s) => s.hasObservation).sort((a, b) => b.queueSize - a.queueSize);

  for (const station of sorted) {
    if (alerts.length >= 2) break;
    const meta = stationMeta(station.stationId, obsByStation);
    const waitLabel = station.waitEstimate.available
      ? formatWait(station.waitEstimate.minMinutes, station.waitEstimate.maxMinutes)
      : "no estimate";
    if (meta.trend === "increasing") {
      alerts.push({
        icon: TrendingUp,
        title: "Queue growing",
        body: `${station.stationName} rose to ${station.queueSize} waiting (${sourceLabel(meta.source)}, ${ageLabel(station.ageMinutes)}).`
      });
    } else if (meta.trend === "improving") {
      alerts.push({
        icon: TrendingDown,
        title: "Queue easing",
        body: `${station.stationName} is improving after the latest report. Now ${waitLabel}.`
      });
    }
  }

  const outdated = demand.find((s) => s.freshness === "STALE" || !s.hasObservation);
  if (outdated && alerts.length < 3) {
    alerts.push({
      icon: Clock,
      title: "Outdated report",
      body: outdated.hasObservation
        ? `${outdated.stationName} data is ${freshnessLabel(outdated.freshness).toLowerCase()} (${outdated.ageMinutes}m old). Report when you arrive.`
        : `${outdated.stationName} has no recent reports. Submit one when you arrive.`
    });
  }

  return alerts;
}

function ageLabel(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
