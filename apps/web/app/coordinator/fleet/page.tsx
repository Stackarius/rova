"use client";

import { Bus, Home, MapPin, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Vehicle, VehicleStatus } from "@/lib/types";
import { vehicleStatus } from "@/lib/status";
import { timeAgo } from "@/lib/format";
import { Alert, Badge, Card, CardBody, ScreenHeader, Select, Skeleton, Stat } from "@/components/ui";

const MANUAL_STATUSES: VehicleStatus[] = [
  "AT_HOME_STATION",
  "BOARDING",
  "FULL",
  "IN_TRANSIT",
  "OUT_OF_SERVICE"
];

export default function FleetPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [overview, vehicles] = await Promise.all([api.fleet.overview(), api.vehicles.list()]);
    return { overview, vehicles: vehicles.vehicles };
  }, []);

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Fleet"
        subtitle="Home and current stations for every bus."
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
        <Alert tone="danger" title="Couldn’t load fleet">
          {error.message}
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)
        ) : (
          <>
            <Stat label="Total buses" value={data?.overview.totals.total ?? 0} />
            <Stat label="Available" value={data?.overview.totals.available ?? 0} />
            <Stat label="In transit" value={data?.overview.totals.inTransit ?? 0} />
            <Stat
              label="Deployed / returning"
              value={data?.overview.totals.deployed ?? 0}
              hint={`${data?.overview.totals.outOfService ?? 0} out of service`}
            />
          </>
        )}
      </div>

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data?.vehicles.map((v) => (
            <VehicleCard key={v.id} vehicle={v} onChanged={reload} />
          ))}
        </div>
      )}

      <p className="text-[11px] text-ink-muted">
        A deployed bus keeps its permanent home station. Its current station changes as the
        deployment progresses and returns home when the coordinator confirms return.
      </p>
    </div>
  );
}

function VehicleCard({ vehicle, onChanged }: { vehicle: Vehicle; onChanged: () => void }) {
  const [updating, setUpdating] = useState(false);
  const [err, setErr] = useState("");
  const status = vehicleStatus(vehicle.status);
  const deployedAway = vehicle.currentStationId !== vehicle.homeStationId;

  async function changeStatus(next: VehicleStatus) {
    setUpdating(true);
    setErr("");
    try {
      await api.vehicles.updateStatus(vehicle.id, next);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not update status.");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-secondary">
              <Bus className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold">{vehicle.registrationNumber}</p>
              <p className="text-xs text-ink-muted">{vehicle.capacity} seats</p>
            </div>
          </div>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-surface-muted p-2.5">
            <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
              <Home className="h-3 w-3" /> Home
            </p>
            <p className="mt-0.5 font-medium">{vehicle.homeStationName}</p>
          </div>
          <div className={`rounded-lg p-2.5 ${deployedAway ? "bg-amber-50" : "bg-surface-muted"}`}>
            <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
              <MapPin className="h-3 w-3" /> Current
            </p>
            <p className="mt-0.5 font-medium">{vehicle.currentStationName}</p>
          </div>
        </div>

        {vehicle.activeDeploymentId ? (
          <p className="text-[11px] text-warn">
            Active deployment in progress — manage status through Deployments.
          </p>
        ) : (
          <Select
            label="Set operational status"
            name={`status-${vehicle.id}`}
            value={vehicle.status}
            disabled={updating}
            onChange={(e) => changeStatus(e.target.value as VehicleStatus)}
            className="h-10 text-sm"
          >
            {MANUAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {vehicleStatus(s).label}
              </option>
            ))}
          </Select>
        )}
        {err && <p className="text-xs text-danger">{err}</p>}
        <p className="text-[11px] text-ink-muted">Last activity {timeAgo(vehicle.lastActivityAt)}</p>
      </CardBody>
    </Card>
  );
}
