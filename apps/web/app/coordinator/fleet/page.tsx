"use client";

import { Bus, Home, MapPin, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Vehicle, VehicleStatus } from "@/lib/types";
import { vehicleStatus } from "@/lib/status";
import { timeAgo } from "@/lib/format";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Input,
  ScreenHeader,
  Select,
  Skeleton,
  Stat,
  Textarea
} from "@/components/ui";

const TransportScene = dynamic(
  () => import("@/components/transport/TransportScene").then((module) => module.TransportScene),
  { ssr: false }
);

const MANUAL_STATUSES: VehicleStatus[] = [
  "AT_HOME_STATION",
  "BOARDING",
  "FULL",
  "IN_TRANSIT",
  "OUT_OF_SERVICE"
];

export default function FleetPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [overview, vehicles, demand, deployments, stations] = await Promise.all([
      api.fleet.overview(),
      api.vehicles.list(),
      api.demand.list(),
      api.deployments.list(),
      api.stations.list()
    ]);
    return {
      overview,
      vehicles: vehicles.vehicles,
      demand: demand.stations,
      deployments: deployments.deployments,
      stations: stations.stations
    };
  }, []);

  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [dispatchReason, setDispatchReason] = useState("");
  const [creating, setCreating] = useState(false);
  const [dispatchError, setDispatchError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const filteredVehicles = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.vehicles ?? []).filter((vehicle) => {
      if (statusFilter && vehicle.status !== statusFilter) return false;
      if (!term) return true;
      return (
        vehicle.registrationNumber.toLowerCase().includes(term) ||
        (vehicle.homeStationName ?? "").toLowerCase().includes(term) ||
        (vehicle.currentStationName ?? "").toLowerCase().includes(term)
      );
    });
  }, [data, search, statusFilter]);

  async function proposeDispatch() {
    if (!selectedVehicleId || !destinationId) return;
    setCreating(true);
    setDispatchError("");
    try {
      await api.deployments.create({
        vehicleId: selectedVehicleId,
        toStationId: destinationId,
        reason: dispatchReason.trim() || "Demand-based fleet transfer"
      });
      setSelectedVehicleId("");
      setDestinationId("");
      setDispatchReason("");
      reload();
    } catch (err) {
      setDispatchError(err instanceof ApiError ? err.message : "Could not propose dispatch.");
    } finally {
      setCreating(false);
    }
  }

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

      <Card>
        <CardBody className="p-3 sm:p-4">
          {loading ? (
            <Skeleton className="h-[300px] w-full rounded-xl sm:h-[420px]" />
          ) : (
            <TransportScene
              stations={data?.demand ?? []}
              vehicles={data?.vehicles ?? []}
              deployments={data?.deployments ?? []}
              coordinatorMode
              onSelectVehicle={(vehicle) => setSelectedVehicleId(vehicle.id)}
            />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_1.4fr_auto] md:items-end">
            <Select
              label="Available bus"
              name="dispatchVehicle"
              value={selectedVehicleId}
              onChange={(event) => setSelectedVehicleId(event.target.value)}
            >
              <option value="">Select a bus</option>
              {(data?.vehicles ?? [])
                .filter((vehicle) => !vehicle.activeDeploymentId && vehicle.status !== "OUT_OF_SERVICE")
                .map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.registrationNumber} · {vehicle.currentStationName}
                  </option>
                ))}
            </Select>
            <Select
              label="Destination"
              name="dispatchDestination"
              value={destinationId}
              onChange={(event) => setDestinationId(event.target.value)}
            >
              <option value="">Select station</option>
              {(data?.stations ?? [])
                .filter((station) => station.active)
                .map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name}
                  </option>
                ))}
            </Select>
            <Textarea
              label="Reason"
              name="dispatchReason"
              value={dispatchReason}
              onChange={(event) => setDispatchReason(event.target.value)}
              placeholder="Why this transfer is needed"
              className="min-h-[44px] h-[44px] py-2.5"
            />
            <Button
              onClick={proposeDispatch}
              loading={creating}
              disabled={!selectedVehicleId || !destinationId}
              className="mb-0 h-11"
            >
              Propose dispatch
            </Button>
          </div>
          {dispatchError && <p className="mt-3 text-xs text-danger">{dispatchError}</p>}
          {selectedVehicleId && destinationId && (
            <p className="mt-3 text-xs text-ink-muted">
              Proposed transfer is not authorized until a coordinator approves and dispatches it in
              Deployments.
            </p>
          )}
        </CardBody>
      </Card>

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

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Input
            label="Search buses"
            name="fleetSearch"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Registration or station"
            className="h-10 text-sm"
          />
        </div>
        <div className="sm:w-56">
          <Select
            label="Status"
            name="fleetStatus"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 text-sm"
          >
            <option value="">All statuses</option>
            {MANUAL_STATUSES.concat(["TEMPORARILY_DEPLOYED", "RETURNING_HOME"]).map((s) => (
              <option key={s} value={s}>
                {vehicleStatus(s).label}
              </option>
            ))}
          </Select>
        </div>
        {(search || statusFilter) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-10"
            onClick={() => {
              setSearch("");
              setStatusFilter("");
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
      ) : filteredVehicles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center">
          <Search className="mx-auto mb-2 h-5 w-5 text-ink-muted" />
          <p className="text-sm font-semibold">No buses match</p>
          <p className="mt-1 text-xs text-ink-muted">Try a different search term or status.</p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredVehicles.map((v) => (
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
          <div className={`rounded-lg p-2.5 ${deployedAway ? "bg-[#FFF3D9]" : "bg-surface-muted"}`}>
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
