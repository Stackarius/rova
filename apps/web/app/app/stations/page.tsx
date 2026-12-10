"use client";

import { MapPin, RefreshCw, Send, Users } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { StationDemand } from "@/lib/types";
import { formatWait, freshnessLabel } from "@/lib/format";
import { freshnessTone } from "@/lib/status";
import { Alert, Badge, Button, Card, CardBody, Input, ScreenHeader, Skeleton } from "@/components/ui";

export default function StationsPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.demand.list();
    return res.stations;
  }, []);

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Stations"
        subtitle="Reported queue conditions across campus."
        action={
          <button
            onClick={reload}
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted hover:bg-surface-secondary"
            aria-label="Refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        }
      />

      <Alert tone="neutral">
        Queue conditions are manually reported, not automatic sensors. Check freshness before relying
        on them.
      </Alert>

      {error && (
        <Alert tone="danger" title="Couldn’t load stations">
          {error.message}
        </Alert>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {data?.map((station) => (
            <StationCard key={station.stationId} station={station} onReported={reload} />
          ))}
        </div>
      )}
    </div>
  );
}

function StationCard({ station, onReported }: { station: StationDemand; onReported: () => void }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(size);
    if (!Number.isFinite(n) || n < 0) {
      setError("Enter a valid queue size.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await api.queues.create({ stationId: station.stationId, queueSize: Math.floor(n), notes });
      setDone(true);
      setOpen(false);
      setSize("");
      setNotes("");
      onReported();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not submit report.");
    } finally {
      setSubmitting(false);
    }
  }

  const wait = station.waitEstimate;
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-secondary">
              <MapPin className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">{station.stationName}</p>
              <p className="text-xs text-ink-muted">
                {station.hasObservation
                  ? `${station.queueSize} in queue · ${station.ageMinutes} min ago`
                  : "No recent reports"}
              </p>
            </div>
          </div>
          {station.hasObservation ? (
            <Badge tone={freshnessTone(station.freshness)}>{freshnessLabel(station.freshness)}</Badge>
          ) : (
            <Badge tone="outline">No data</Badge>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl bg-surface-muted px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Users className="h-3.5 w-3.5" /> Estimated wait
          </div>
          <span className="text-sm font-semibold">
            {wait.available ? formatWait(wait.minMinutes, wait.maxMinutes) : "Insufficient live data"}
          </span>
        </div>

        {done && <p className="text-xs font-medium text-success">Thanks — your queue report was submitted.</p>}

        {!open ? (
          <Button variant="secondary" size="sm" fullWidth onClick={() => setOpen(true)}>
            <Send className="h-3.5 w-3.5" /> Report queue
          </Button>
        ) : (
          <form onSubmit={submit} className="space-y-2.5 rounded-xl border border-line p-3">
            <Input
              label="Current queue size"
              name="queueSize"
              type="number"
              inputMode="numeric"
              min={0}
              required
              value={size}
              onChange={(e) => setSize(e.target.value)}
              placeholder="e.g. 20"
            />
            <Input
              label="Note (optional)"
              name="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. two buses loading"
            />
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={submitting}>
                Submit
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
            <p className="text-[11px] text-ink-muted">
              Student reports are unverified until confirmed by an operator or coordinator.
            </p>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
