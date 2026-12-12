"use client";

import { ArrowRight, Check, Home, MapPin, Plus, RotateCcw, Truck, X } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Deployment, DeploymentStatus } from "@/lib/types";
import { deploymentStatus } from "@/lib/status";
import { formatDateTime, timeAgo } from "@/lib/format";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  ScreenHeader,
  Select,
  Skeleton,
  Textarea
} from "@/components/ui";

const ACTIVE_STATUSES: DeploymentStatus[] = ["PROPOSED", "APPROVED", "DISPATCHED", "SERVING", "RETURNING"];

export default function DeploymentsPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [deployments, vehicles, stations] = await Promise.all([
      api.deployments.list(),
      api.vehicles.list(),
      api.stations.list()
    ]);
    return {
      deployments: deployments.deployments,
      vehicles: vehicles.vehicles,
      stations: stations.stations
    };
  }, []);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ vehicleId: "", toStationId: "", reason: "" });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const active = (data?.deployments ?? []).filter((d) => ACTIVE_STATUSES.includes(d.status));
  const history = (data?.deployments ?? []).filter((d) => !ACTIVE_STATUSES.includes(d.status));
  const availableVehicles = (data?.vehicles ?? []).filter(
    (v) => !v.activeDeploymentId && v.status !== "OUT_OF_SERVICE"
  );

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");
    setCreating(true);
    try {
      await api.deployments.create(form);
      setForm({ vehicleId: "", toStationId: "", reason: "" });
      setShowForm(false);
      reload();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "Could not create transfer.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Deployments"
        subtitle="Propose, approve and track bus transfers."
        action={
          <Button size="sm" onClick={() => setShowForm((s) => !s)}>
            <Plus className="h-4 w-4" /> New transfer
          </Button>
        }
      />

      {error && (
        <Alert tone="danger" title="Couldn’t load deployments">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {showForm && (
        <Card>
          <CardBody>
            <form onSubmit={onCreate} className="space-y-3">
              <Select
                label="Bus"
                name="vehicleId"
                required
                value={form.vehicleId}
                onChange={(e) => setForm((f) => ({ ...f, vehicleId: e.target.value }))}
              >
                <option value="">Select an available bus</option>
                {availableVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNumber} · currently {v.currentStationName}
                  </option>
                ))}
              </Select>
              <Select
                label="Destination station"
                name="toStationId"
                required
                value={form.toStationId}
                onChange={(e) => setForm((f) => ({ ...f, toStationId: e.target.value }))}
              >
                <option value="">Select a station</option>
                {data?.stations
                  .filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
              <Textarea
                label="Reason"
                name="reason"
                required
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Why is this transfer needed? e.g. high queue at destination."
              />
              {createError && <Alert tone="danger">{createError}</Alert>}
              <div className="flex gap-2">
                <Button type="submit" loading={creating} disabled={!form.vehicleId || !form.toStationId}>
                  Create transfer
                </Button>
                <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
          Active ({active.length})
        </h2>
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
        ) : active.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
            No active deployments. Create a transfer or approve a recommendation.
          </div>
        ) : (
          <div className="space-y-3">
            {active.map((d) => (
              <DeploymentCard key={d.id} deployment={d} onAction={reload} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">History</h2>
        {loading ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : history.length === 0 ? (
          <EmptyState icon={Truck} title="No past deployments" description="Completed and rejected transfers appear here." />
        ) : (
          <div className="space-y-2">
            {history.map((d) => (
              <HistoryCard key={d.id} deployment={d} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function DeploymentCard({ deployment, onAction }: { deployment: Deployment; onAction: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const s = deploymentStatus(deployment.status);

  async function act(action: string) {
    setBusy(action);
    setErr("");
    try {
      await api.deployments.action(deployment.id, action);
      onAction();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Action failed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-base font-semibold">{deployment.vehicleRegistration}</p>
            <p className="flex items-center gap-1 text-xs text-ink-muted">
              {deployment.fromStationName} <ArrowRight className="h-3 w-3" /> {deployment.toStationName}
            </p>
          </div>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>

        <p className="rounded-lg bg-surface-muted px-3 py-2 text-xs text-ink-muted">{deployment.reason}</p>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-muted">
          <span>Proposed {timeAgo(deployment.createdAt)}</span>
          {deployment.dispatchedAt && <span>Dispatched {formatDateTime(deployment.dispatchedAt)}</span>}
          {deployment.arrivedAt && <span>Arrived {formatDateTime(deployment.arrivedAt)}</span>}
          {deployment.returningAt && <span>Returning {formatDateTime(deployment.returningAt)}</span>}
        </div>

        {err && <Alert tone="danger">{err}</Alert>}

        <div className="flex flex-wrap gap-2">
          {deployment.status === "PROPOSED" && (
            <>
              <Button size="sm" onClick={() => act("approve")} loading={busy === "approve"}>
                <Check className="h-3.5 w-3.5" /> Approve
              </Button>
              <Button size="sm" variant="danger" onClick={() => act("reject")} loading={busy === "reject"}>
                <X className="h-3.5 w-3.5" /> Reject
              </Button>
            </>
          )}
          {deployment.status === "APPROVED" && (
            <>
              <Button size="sm" onClick={() => act("dispatch")} loading={busy === "dispatch"}>
                <Truck className="h-3.5 w-3.5" /> Dispatch bus
              </Button>
              <Button size="sm" variant="ghost" onClick={() => act("cancel")} loading={busy === "cancel"}>
                Cancel
              </Button>
            </>
          )}
          {deployment.status === "DISPATCHED" && (
            <Button size="sm" onClick={() => act("serve")} loading={busy === "serve"}>
              <MapPin className="h-3.5 w-3.5" /> Mark serving at destination
            </Button>
          )}
          {deployment.status === "SERVING" && (
            <Button size="sm" onClick={() => act("return")} loading={busy === "return"}>
              <RotateCcw className="h-3.5 w-3.5" /> Initiate return home
            </Button>
          )}
          {deployment.status === "RETURNING" && (
            <Button size="sm" onClick={() => act("complete")} loading={busy === "complete"}>
              <Home className="h-3.5 w-3.5" /> Confirm return to home
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

function HistoryCard({ deployment }: { deployment: Deployment }) {
  const s = deploymentStatus(deployment.status);
  return (
    <div className="flex items-center justify-between rounded-xl border border-line bg-white px-3.5 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{deployment.vehicleRegistration}</p>
        <p className="truncate text-xs text-ink-muted">
          {deployment.fromStationName} → {deployment.toStationName} · {timeAgo(deployment.updatedAt)}
        </p>
      </div>
      <Badge tone={s.tone}>{s.label}</Badge>
    </div>
  );
}
