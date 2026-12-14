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
  User,
  X
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError, streamQueueEvents } from "@/lib/api";
import type { QueueHistoryEntry, QueueLive, QueueMe, QueueObservation, StationDemand } from "@/lib/types";
import { formatWait, freshnessLabel, timeAgo } from "@/lib/format";
import { Alert, Button, Input, Skeleton, cn } from "@/components/ui";
import { MotionBar, Reveal } from "@/components/motion";
import { motion } from "framer-motion";
import { QueueCardSheet } from "@/features/queue-card/queue-card";
import { useEscapeKey } from "@/hooks/use-escape-key";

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
  }, [], { cacheKey: "stations" });

  const [selectedId, setSelectedId] = useState("");
  const [reporting, setReporting] = useState<StationDemand | null>(null);

  const demand = data?.demand ?? [];
  const obsByStation = groupObservations(data?.observations ?? []);
  const sortedStations = [...demand].sort((a, b) => b.queueSize - a.queueSize);
  const maxQueue = Math.max(1, ...demand.map((s) => s.queueSize));
  const selectedStation = demand.find((s) => s.stationId === selectedId) ?? sortedStations[0];
  const selectedMeta = selectedStation ? stationMeta(selectedStation, obsByStation) : undefined;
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
      // Poll/SSE refreshes only re-render when something actually changed.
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

  const tickets = data?.tickets ?? [];
  const activeTicket = tickets.find((t) => t.status === "ACTIVE" || t.status === "IN_USE");
  const completedTicket = tickets.find((t) => t.status === "REDEEMED");
  const journeyStep =
    activeTicket?.status === "IN_USE" ? 3 : activeTicket ? 1 : completedTicket ? 4 : 0;

  const alerts = buildAlerts(demand, obsByStation);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Queue intelligence</h1>
        </div>
        <button
          type="button"
          className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#176B52] px-4 text-sm font-bold text-white disabled:bg-[#647067]"
          disabled={!selectedStation}
          onClick={() => selectedStation && setReporting(selectedStation)}
        >
          <Send className="h-4 w-4" /> Report
        </button>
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
        <Skeleton className="h-[150px] w-full rounded-[22px]" />
      ) : selectedStation && selectedMeta ? (
        <Reveal>
          <QueueHero
            station={selectedStation}
            meta={selectedMeta}
            journeyStep={journeyStep}
            hasJourney={Boolean(activeTicket || completedTicket)}
            onReport={() => setReporting(selectedStation)}
            stations={sortedStations}
            onStationChange={setSelectedId}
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

      {selectedStation && (
        <Reveal delay={0.04}>
          <QueuePositionPanel
            station={selectedStation}
            live={queueLive}
            me={queueMe}
            loading={queueActionLoading}
            error={queueActionError}
            onJoin={() => setJoinConfirm(true)}
            onLeave={leaveQueue}
            onRenew={renewQueue}
            onCorrect={() => setCorrectionOpen(true)}
            onShare={() => {
              setCardHistory(null);
              setCardOpen(true);
            }}
            updatedAt={lastUpdated}
            streaming={streaming}
            onRefresh={refreshQueue}
          />
        </Reveal>
      )}

      {queueHistory.length > 0 && (
        <Reveal delay={0.06}>
          <QueueHistoryPanel
            entries={queueHistory}
            onShare={(entry) => {
              setCardHistory(entry);
              setCardOpen(true);
            }}
          />
        </Reveal>
      )}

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

      <Reveal delay={0.08}>
        <section>
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="mt-1 text-lg font-bold tracking-[-0.03em] text-[#202923]">Queue alerts</h2>
            </div>
            {alerts.length > 0 && (
              <span className="rounded-full bg-[#FCEAEA] px-2.5 py-1 text-[9px] font-bold text-[#C43D3D]">
                {alerts.length} active
              </span>
            )}
          </div>

          <div className="mt-3 space-y-2">
            {alerts.length === 0 ? (
              <div className="rounded-[18px] border border-[#E8F5EC] bg-[#E8F5EC] p-4">
                <p className="text-sm font-bold text-[#16804A]">Conditions look steady</p>
                <p className="mt-1 text-xs text-[#647067]">No urgent station alerts right now.</p>
              </div>
            ) : (
              alerts.slice(0, 4).map((alert, i) => (
                <div
                  key={`${alert.title}-${i}`}
                  className={cn(
                    "flex gap-3 rounded-[18px] border p-4",
                    i === 0
                      ? "border-[#176B52] bg-[#202923] text-white"
                      : "border-[#D9E3D8] bg-white text-[#202923]"
                  )}
                >
                  <span className={cn(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-[10px]",
                    i === 0 ? "bg-[#176B52] text-white" : "bg-[#EAF2ED] text-[#176B52]"
                  )}>
                    <alert.icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{alert.title}</p>
                    <p className={cn("mt-1 text-xs leading-relaxed", i === 0 ? "text-white/58" : "text-[#647067]")}>
                      {alert.body}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

      </Reveal>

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

/* --------------------------------- Hero ---------------------------------- */

function QueuePositionPanel({
  station,
  live,
  me,
  loading,
  error,
  onJoin,
  onLeave,
  onRenew,
  onCorrect,
  onShare,
  updatedAt,
  streaming,
  onRefresh
}: {
  station: StationDemand;
  live: QueueLive | null;
  me: QueueMe | null;
  loading: boolean;
  error: string;
  onJoin: () => void;
  onLeave: () => void;
  onRenew: () => void;
  onCorrect: () => void;
  onShare: () => void;
  updatedAt: number | null;
  streaming: boolean;
  onRefresh: () => void;
}) {
  const queueSize = live?.estimatedQueueSize ?? station.queueSize;
  const activity = live?.activity ?? "STABLE";
  const confidence = live?.confidence ?? "LOW";
  const wait = live?.waitEstimate ?? station.waitEstimate;
  const lengthMin = live?.queueLengthMinMetres;
  const lengthMax = live?.queueLengthMaxMetres;
  const currentPosition = me?.active ? me.estimatedPosition : undefined;
  const peopleAhead = me?.active ? me.peopleAhead : undefined;
  const markerCount = Math.min(10, Math.max(1, queueSize));
  const tailCount = Math.max(0, queueSize - markerCount);
  const youBeyondMarkers = currentPosition != null && currentPosition > markerCount;
  const expiresInMin =
    me?.active && me.expiresAt
      ? Math.round((new Date(me.expiresAt).getTime() - Date.now()) / 60000)
      : null;
  const expiringSoon = expiresInMin != null && expiresInMin <= 5;

  return (
    <section className="overflow-hidden rounded-[22px] border border-[#D9E3D8] bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-[#D9E3D8] px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">
            <span className={cn("h-1.5 w-1.5 rounded-full", streaming ? "bg-[#16804A]" : "bg-[#A9650B]")} />
            Live position
          </p>
          <p className="mt-0.5 truncate text-sm font-bold text-[#202923]">{station.stationName}</p>
          <p className="mt-0.5 text-[9px] text-[#647067]">
            {streaming ? "Live updates on" : "Reconnecting…"} · {updatedLabel(updatedAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            title={live?.confidenceReasons?.join(" · ")}
            className={cn(
              "rounded-full px-2.5 py-1 text-[8px] font-bold uppercase",
              confidence === "HIGH" ? "bg-[#E8F5EC] text-[#16804A]" : confidence === "MEDIUM" ? "bg-[#FFF3D9] text-[#8A5209]" : "bg-[#E9EDE5] text-[#647067]"
            )}
          >
            {confidence} confidence{live ? ` · ${live.confidenceScore}` : ""}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh queue position"
            className="grid h-8 w-8 place-items-center rounded-full border border-[#D9E3D8] text-[#647067] transition-colors hover:border-[#B8D96B] hover:text-[#176B52]"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.25fr_0.75fr]">
        <div className="relative min-h-[300px] overflow-hidden bg-[#F4F2E9] p-4 sm:p-5">
          <div className="absolute left-1/2 top-5 h-[1px] w-[78%] -translate-x-1/2 bg-[#D9E3D8]" />
          <div className="relative z-10 mx-auto flex h-16 w-28 items-center justify-center rounded-[12px] border-[3px] border-white bg-[#176B52] text-white shadow-[0_12px_30px_rgba(23,107,82,0.18)]">
            <Bus className="h-7 w-7" />
            <span className="absolute -bottom-2 h-3 w-3 rounded-full border-2 border-[#F4F2E9] bg-[#B8D96B]" />
          </div>

          <div className="absolute left-1/2 top-[92px] h-[15px] w-[15px] -translate-x-1/2 rounded-full bg-[#176B52]">
            <span className="absolute left-1/2 top-full h-[72px] w-px -translate-x-1/2 border-l border-dashed border-[#647067]" />
          </div>

          <div className="absolute inset-x-4 bottom-10 flex items-end justify-center gap-1.5 sm:gap-3" aria-hidden>
            {(youBeyondMarkers
              ? [...Array.from({ length: markerCount }, (_, index) => index + 1), currentPosition as number]
              : Array.from({ length: markerCount }, (_, index) => index + 1)
            ).map((positionFromFront, index) => {
              const isCurrent = currentPosition === positionFromFront;
              const isLastVisible = index === markerCount - 1;
              const showsTail = isLastVisible && tailCount > 0 && !youBeyondMarkers;
              const isCompressedYou = youBeyondMarkers && index === markerCount;
              return (
                <div key={`${positionFromFront}-${index}`} className="relative flex flex-col items-center">
                  {(showsTail || isCompressedYou) && (
                    <span className="absolute -top-6 whitespace-nowrap text-[8px] font-bold text-[#647067]">
                      {isCompressedYou ? `+${(currentPosition as number) - markerCount} ahead` : `+${tailCount}`}
                    </span>
                  )}
                  <motion.span
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.04 }}
                    className={cn(
                      "grid h-8 w-8 place-items-center rounded-full border-[3px] border-white text-[9px] font-bold shadow-sm sm:h-9 sm:w-9",
                      isCurrent ? "h-10 w-10 bg-[#176B52] text-white sm:h-11 sm:w-11" : "bg-[#E4EFD0] text-[#125640]"
                    )}
                  >
                    {isCurrent ? "YOU" : positionFromFront}
                  </motion.span>
                </div>
              );
            })}
          </div>
          <p className="absolute bottom-4 left-0 right-0 text-center text-[8px] font-bold uppercase tracking-[0.14em] text-[#647067]">
            End of estimated queue
          </p>
        </div>

        <div className="border-t border-[#D9E3D8] p-4 lg:border-l lg:border-t-0 lg:p-5">
          {me?.active ? (
            <>
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">Your estimate</p>
              <div className="mt-3 grid grid-cols-2 gap-2" aria-live="polite">
                <Metric label="Position" value={`#${currentPosition} of ~${queueSize}`} />
                <Metric label="Ahead" value={`${peopleAhead ?? 0}`} />
                <Metric
                  label="To front"
                  value={me.distanceMinMetres != null ? `~${me.distanceMinMetres.toFixed(1)}–${me.distanceMaxMetres?.toFixed(1)}m` : "Estimating"}
                />
                <Metric label="Activity" value={activity === "GROWING" ? "Growing" : activity === "SHRINKING" ? "Shrinking" : "Stable"} />
              </div>
              <div className="mt-3">
                <Metric label="Queue length" value={lengthMin != null ? `~${lengthMin.toFixed(1)}–${lengthMax?.toFixed(1)}m` : "Estimating"} />
              </div>
              <p className="mt-3 text-[10px] leading-relaxed text-[#647067]">
                Estimated with approximately {(me?.spacingMetres ?? live?.spacingMetres ?? 0.8).toFixed(1)} metres of spacing
                {live?.spacingCalibrated ? `, calibrated from ${live.boardingsLastHour} recent boardings` : ""}. This is not exact physical tracking.
              </p>
              {expiresInMin != null && (
                <p className={cn("mt-3 text-[10px] font-semibold", expiringSoon ? "text-[#A9650B]" : "text-[#647067]")}>
                  {expiresInMin > 0
                    ? `Your spot expires in ${expiresInMin} min${expiringSoon ? " - renew to keep it." : "."}`
                    : "Your spot has expired - renew or rejoin."}
                </p>
              )}
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button type="button" onClick={onRenew} disabled={loading} className="h-10 rounded-full border border-[#D9E3D8] text-xs font-bold text-[#202923]">Renew</button>
                <button type="button" onClick={onCorrect} className="h-10 rounded-full border border-[#E4EFD0] text-xs font-bold text-[#176B52]">Correct</button>
                <button type="button" onClick={onLeave} disabled={loading} className="h-10 rounded-full border border-[#EFC2C2] text-xs font-bold text-[#C43D3D]">Leave</button>
              </div>
              <button type="button" onClick={onShare} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#EAF2ED] text-xs font-bold text-[#176B52]">
                <Share2 className="h-3.5 w-3.5" /> Share queue card
              </button>
            </>
          ) : (
            <>
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">Before you join</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Metric
                  label="Est. wait"
                  value={wait.available ? `${wait.minMinutes}–${wait.maxMinutes} min` : "Not enough data"}
                />
                <Metric label="Queue length" value={lengthMin != null ? `~${lengthMin.toFixed(1)}–${lengthMax?.toFixed(1)}m` : "Estimating"} />
                <Metric label="Activity" value={activity === "GROWING" ? "Growing" : activity === "SHRINKING" ? "Shrinking" : "Stable"} />
              </div>
              {wait.available && (
                <p className="mt-2 text-[9px] leading-relaxed text-[#647067]">
                  {wait.basis} · {wait.confidence} confidence
                </p>
              )}
              <button type="button" onClick={onJoin} className="mt-4 flex h-12 w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white">
                {queueSize > 0 ? "Join this queue" : "Start this queue"} <ArrowRight className="h-4 w-4" />
              </button>
              <p className="mt-3 text-[10px] leading-relaxed text-[#647067]">
                Only join if you are physically at this station and joining the line.
                {queueSize === 0 ? " Starting opens the queue and puts you first." : ""}
              </p>
            </>
          )}
          {error && <p className="mt-3 text-xs font-medium text-[#C43D3D]">{error}</p>}
        </div>
      </div>
    </section>
  );
}

/* ----------------------------- Queue history ----------------------------- */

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
    <section className="overflow-hidden rounded-[22px] border border-[#D9E3D8] bg-white">
      <div className="border-b border-[#D9E3D8] px-4 py-3 sm:px-5">
        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">History</p>
        <p className="mt-0.5 text-sm font-bold text-[#202923]">Your last queues</p>
        <p className="mt-0.5 text-[10px] text-[#647067]">Share the card or send the queue link, even after you leave.</p>
      </div>
      <ul className="divide-y divide-[#D9E3D8]">
        {entries.map((entry) => {
          const status = HISTORY_STATUS[entry.status] ?? HISTORY_STATUS.LEFT;
          const minutes = Math.max(
            0,
            Math.round((new Date(entry.endedAt).getTime() - new Date(entry.joinedAt).getTime()) / 60000)
          );
          return (
            <li key={entry.checkInId} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-bold text-[#202923]">
                  <span className="truncate">{entry.stationName}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[8px] font-bold uppercase", status.tone)}>
                    {status.label}
                  </span>
                </p>
                <p className="mt-0.5 text-[10px] text-[#647067]">
                  {timeAgo(entry.endedAt)} · {minutes} min in line · Position #{entry.position} of ~{entry.queueSize}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  onClick={() => onShare(entry)}
                  aria-label={`Share queue card for ${entry.stationName}`}
                  className="flex h-8 items-center gap-1 rounded-full bg-[#EAF2ED] px-3 text-[10px] font-bold text-[#176B52]"
                >
                  <Share2 className="h-3 w-3" /> Card
                </button>
                <button
                  type="button"
                  onClick={() => copyLink(entry)}
                  aria-label={`Copy queue link for ${entry.stationName}`}
                  className="flex h-8 items-center gap-1 rounded-full border border-[#D9E3D8] px-3 text-[10px] font-bold text-[#647067]"
                >
                  {copiedId === entry.checkInId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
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

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] border border-[#D9E3D8] bg-[#F4F2E9] p-3">
      <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#647067]">{label}</p>
      <p className="mt-1 text-sm font-bold text-[#202923]">{value}</p>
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
  useEscapeKey(onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm queue join"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-[28px] bg-white px-5 pb-[calc(var(--safe-bottom)+20px)] pt-3 sm:rounded-[28px] sm:pb-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#D9E3D8]" />
        <div className="mt-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="mt-1 text-xl font-bold tracking-[-0.03em] text-[#202923]">
              {starting ? `Start the queue at ${stationName}?` : `Join ${stationName}?`}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-[#647067]">
          {starting
            ? "No one is checked in yet. Confirm that you are physically at this station - you will be first in line and others can join behind you."
            : "Confirm that you are physically at this station and joining the physical line. Your position is an estimate, not exact tracking."}
        </p>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className="mt-5 flex h-12 w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white disabled:bg-[#647067]"
        >
          {loading ? "Joining…" : starting ? "I am starting this queue" : "I am joining this queue"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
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

  useEscapeKey(onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Correct queue position"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-[28px] bg-white px-5 pb-[calc(var(--safe-bottom)+20px)] pt-3 sm:rounded-[28px] sm:pb-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#D9E3D8]" />
        <div className="mt-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="mt-1 text-xl font-bold text-[#202923]">Where are you in line?</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[#647067]">
          Adjust your estimated place at {stationName}. This changes only your queue estimate and is limited to the active queue.
        </p>
        <label className="mt-5 block">
          <span className="mb-2 block text-xs font-bold text-[#202923]">Estimated position</span>
          <Input
            name="queuePosition"
            type="number"
            min={1}
            max={count}
            value={String(position)}
            onChange={(event) => setPosition(Math.max(1, Math.min(count, Number(event.target.value) || 1)))}
          />
        </label>
        {error && <p className="mt-3 text-xs font-medium text-[#C43D3D]">{error}</p>}
        <button type="button" onClick={submit} disabled={submitting} className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-[#176B52] text-sm font-bold text-white disabled:bg-[#647067]">
          {submitting ? "Updating…" : "Update estimated position"}
        </button>
      </div>
    </div>
  );
}

function QueueHero({
  station,
  meta,
  journeyStep,
  hasJourney,
  onReport,
  stations,
  onStationChange
}: {
  station: StationDemand;
  meta: StationMeta;
  journeyStep: number;
  hasJourney: boolean;
  onReport: () => void;
  stations: StationDemand[];
  onStationChange: (stationId: string) => void;
}) {
  const TrendIcon =
    meta.trend === "increasing" ? TrendingUp : meta.trend === "improving" ? TrendingDown : Minus;
  const [stationMenuOpen, setStationMenuOpen] = useState(false);

  return (
    <div className="grid gap-3 rounded-[22px] bg-[#202923] p-4 text-white sm:grid-cols-[1fr_auto] sm:items-center sm:px-5">
      <div className="min-w-0">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[11px] bg-[#176B52]">
            <Bus className="h-4 w-4" />
          </span>
          <div className="relative min-w-0 flex-1">
            <span className="mb-1 block text-[8px] font-bold uppercase tracking-[0.14em] text-white/60">Selected station</span>
            <button
              type="button"
              onClick={() => setStationMenuOpen((open) => !open)}
              aria-haspopup="listbox"
              aria-expanded={stationMenuOpen}
              className="flex h-9 w-full max-w-[280px] items-center justify-between gap-2 rounded-[10px] border border-white/10 bg-white/[0.08] px-3 text-left text-sm font-bold text-white outline-none"
            >
              <span className="truncate">{station.stationName}</span>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-white/55 transition-transform", stationMenuOpen && "rotate-180")} />
            </button>

            {stationMenuOpen && (
              <div
                role="listbox"
                aria-label="Switch station"
                className="absolute left-0 top-[54px] z-50 max-h-[280px] w-full max-w-[280px] overflow-y-auto rounded-[14px] border border-white/10 bg-white p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.28)]"
              >
                {stations.map((item) => {
                  const selected = item.stationId === station.stationId;
                  return (
                    <button
                      key={item.stationId}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onStationChange(item.stationId);
                        setStationMenuOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-[9px] px-3 py-2.5 text-left text-xs font-bold",
                        selected ? "bg-[#EAF2ED] text-[#176B52]" : "text-[#202923] hover:bg-[#F4F2E9]"
                      )}
                    >
                      <span className="truncate">{item.stationName}</span>
                      {selected && <span className="ml-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#176B52]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <p className="mt-2 text-[10px] text-white/60">
          {station.hasObservation ? `${sourceLabel(meta.source)} • ${timeAgo(stationAge(station.ageMinutes))}` : "No recent reports"}
        </p>
      </div>

      <div className="grid grid-cols-3 divide-x divide-white/10 rounded-[14px] border border-white/10">
        <div className="px-3 py-2 text-center sm:px-5">
          <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-white/60">Queue</p>
          <p className="mt-1 text-sm font-bold">{station.queueSize}</p>
        </div>
        <div className="px-3 py-2 text-center sm:px-5">
          <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-white/60">Wait</p>
          <p className="mt-1 whitespace-nowrap text-sm font-bold">{meta.waitLabel}</p>
        </div>
        <button type="button" onClick={onReport} className="px-3 py-2 text-center sm:px-5">
          <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#B8D96B]">Update</p>
          <p className="mt-1 flex items-center justify-center text-sm font-bold"><TrendIcon className="mr-1 h-3.5 w-3.5" /> Report</p>
        </button>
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
        "min-h-[82px] rounded-[16px] border bg-white p-3.5 text-left transition",
        selected
          ? "border-[#176B52] shadow-[0_8px_24px_rgba(23,107,82,0.08)]"
          : "border-[#D9E3D8] hover:border-[#E4EFD0]"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-sm font-bold text-[#202923]">{station.stationName}</p>
        <span className={cn(
          "shrink-0 rounded-full px-2 py-0.5 text-[8px] font-bold uppercase",
          meta.level === "HIGH" ? "bg-[#FCEAEA] text-[#C43D3D]" : meta.level === "MODERATE" ? "bg-[#FFF3D9] text-[#A9650B]" : "bg-[#EAF2ED] text-[#176B52]"
        )}>
          {meta.level}
        </span>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-xs text-[#647067]">
          {stale ? "Needs update" : `${station.queueSize} waiting`}
        </p>
        <p className="text-[10px] font-bold text-[#176B52]">
          {stale ? freshnessLabel(station.freshness) : meta.waitLabel}
        </p>
      </div>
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

  useEscapeKey(onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <form onSubmit={submit} className="w-full max-w-md rounded-t-[32px] bg-white p-6 sm:rounded-[32px]">
        <div className="flex items-center justify-between">
          <div>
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
