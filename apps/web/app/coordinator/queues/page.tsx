"use client";

import { AlertTriangle, RefreshCw, Send, Signal } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import { formatWait, freshnessLabel } from "@/lib/format";
import { freshnessTone } from "@/lib/status";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Input,
  ScreenHeader,
  Select,
  Skeleton
} from "@/components/ui";

export default function CoordinatorQueuesPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.demand.list();
    return res.stations;
  }, []);

  const [stationId, setStationId] = useState("");
  const [size, setSize] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(size);
    if (!stationId || !Number.isFinite(n) || n < 0) {
      setFormError("Select a station and enter a valid queue size.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    setDone(false);
    try {
      await api.queues.create({ stationId, queueSize: Math.floor(n), notes });
      setDone(true);
      setSize("");
      setNotes("");
      reload();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not record observation.");
    } finally {
      setSubmitting(false);
    }
  }

  const sorted = [...(data ?? [])].sort((a, b) => b.waitEstimate.pointMinutes - a.waitEstimate.pointMinutes);

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Stations & demand"
        subtitle="Reported queue conditions and wait estimates."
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

      <Alert tone="neutral">
        Wait estimates are derived from reported queue size, available buses and bus capacity. They
        are explainable estimates, not live sensor measurements.
      </Alert>

      <Card>
        <CardBody>
          <form onSubmit={onSubmit} className="space-y-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Send className="h-3.5 w-3.5" /> Record verified observation
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Station"
                name="stationId"
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              >
                <option value="">Select a station</option>
                {data?.map((s) => (
                  <option key={s.stationId} value={s.stationId}>
                    {s.stationName}
                  </option>
                ))}
              </Select>
              <Input
                label="Queue size"
                name="queueSize"
                type="number"
                min={0}
                inputMode="numeric"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="e.g. 25"
              />
            </div>
            <Input
              label="Note (optional)"
              name="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. three buses loading"
            />
            {formError && <p className="text-xs text-danger">{formError}</p>}
            {done && <p className="text-xs font-medium text-success">Observation recorded as verified.</p>}
            <Button type="submit" loading={submitting}>
              Record observation
            </Button>
          </form>
        </CardBody>
      </Card>

      {error && <Alert tone="danger">{error.message}</Alert>}

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
          No stations configured.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {sorted.map((s) => {
            const w = s.waitEstimate;
            const stale = s.freshness === "STALE";
            return (
              <Card key={s.stationId}>
                <CardBody className="space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-secondary">
                        <Signal className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold">{s.stationName}</p>
                        <p className="text-xs text-ink-muted">
                          {s.hasObservation ? `${s.queueSize} in queue · ${s.ageMinutes} min old` : "No reported data"}
                        </p>
                      </div>
                    </div>
                    <Badge tone={s.hasObservation ? freshnessTone(s.freshness) : "outline"}>
                      {s.hasObservation ? freshnessLabel(s.freshness) : "No data"}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-surface-muted p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-ink-muted">Est. wait</p>
                      <p className="mt-0.5 text-sm font-semibold">
                        {w.available ? formatWait(w.minMinutes, w.maxMinutes) : "Insufficient data"}
                      </p>
                    </div>
                    <div className="rounded-lg bg-surface-muted p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-ink-muted">Available buses</p>
                      <p className="mt-0.5 text-sm font-semibold">{s.availableBuses}</p>
                    </div>
                  </div>

                  {stale && (
                    <p className="flex items-center gap-1.5 text-[11px] text-danger">
                      <AlertTriangle className="h-3 w-3" /> Queue data is stale. Treat the estimate with caution.
                    </p>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
