"use client";

import { ArrowRight, Bus, Check, MapPin, ScanLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { vehicleStatus } from "@/lib/status";
import { useOperatorSelection } from "@/features/operator/selection";
import { Alert, Badge, Button, Card, CardBody, ScreenHeader, Select, Skeleton } from "@/components/ui";

export default function OperatorHomePage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [vehicles, stations, validations] = await Promise.all([
      api.vehicles.list(),
      api.stations.list(),
      api.validations.list(5)
    ]);
    return {
      vehicles: vehicles.vehicles,
      stations: stations.stations,
      validations: validations.validations
    };
  }, []);
  const { selection, ready, save } = useOperatorSelection();

  const [vehicleId, setVehicleId] = useState("");
  const [stationId, setStationId] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (selection) {
      setVehicleId(selection.vehicleId);
      setStationId(selection.stationId);
    }
  }, [selection]);

  const vehicles = useMemo(
    () => (data?.vehicles ?? []).filter((v) => v.status !== "OUT_OF_SERVICE"),
    [data]
  );
  const selectedVehicle = vehicles.find((v) => v.id === vehicleId);
  const selectedStation = data?.stations.find((s) => s.id === stationId);
  const canSave = Boolean(selectedVehicle && selectedStation);

  async function onSave() {
    if (!selectedVehicle || !selectedStation) return;
    await save({
      vehicleId: selectedVehicle.id,
      stationId: selectedStation.id,
      vehicleLabel: `${selectedVehicle.registrationNumber} (${selectedVehicle.capacity} seats)`,
      stationName: selectedStation.name
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="space-y-4">
      <ScreenHeader title="Operator" subtitle="Select your bus and station to begin scanning." />

      {error && (
        <Alert tone="danger" title="Couldn’t load operator data">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      <Card>
        <CardBody className="space-y-3">
          <p className="text-sm font-semibold">Current assignment</p>
          {loading || !ready ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-surface-muted p-3">
                <p className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-ink-muted">
                  <Bus className="h-3 w-3" /> Bus
                </p>
                <p className="mt-1 text-sm font-semibold">{selection?.vehicleLabel || "Not set"}</p>
              </div>
              <div className="rounded-xl bg-surface-muted p-3">
                <p className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-ink-muted">
                  <MapPin className="h-3 w-3" /> Station
                </p>
                <p className="mt-1 text-sm font-semibold">{selection?.stationName || "Not set"}</p>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-3">
          <div className="space-y-2.5">
            <Select
              label="Bus"
              name="vehicle"
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              disabled={loading}
            >
              <option value="">Select a bus</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNumber} · {v.capacity} seats · {v.currentStationName}
                </option>
              ))}
            </Select>
            <Select
              label="Station"
              name="station"
              value={stationId}
              onChange={(e) => setStationId(e.target.value)}
              disabled={loading}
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
          </div>
          <Button fullWidth onClick={onSave} disabled={!canSave} variant="secondary">
            {saved ? (
              <>
                <Check className="h-4 w-4" /> Saved
              </>
            ) : (
              "Save assignment"
            )}
          </Button>
          {selectedVehicle && (
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>
                Home: {selectedVehicle.homeStationName} · Current: {selectedVehicle.currentStationName}
              </span>
              <Badge tone={vehicleStatus(selectedVehicle.status).tone}>
                {vehicleStatus(selectedVehicle.status).label}
              </Badge>
            </div>
          )}
        </CardBody>
      </Card>

      <Link href="/operator/scan" className={selection ? "" : "pointer-events-none"}>
        <Button fullWidth size="lg" disabled={!selection}>
          <ScanLine className="h-4 w-4" /> Open scanner
          <ArrowRight className="h-4 w-4" />
        </Button>
      </Link>
      {!selection && (
        <p className="text-center text-xs text-ink-muted">Select and save a bus and station first.</p>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Recent scans</h2>
          <Link href="/operator/history" className="text-xs font-semibold text-ink underline">
            View all
          </Link>
        </div>
        {loading ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : data && data.validations.length > 0 ? (
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {data.validations.map((v) => (
              <div key={v.id} className="flex items-center justify-between px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-medium">{v.type === "BOARDING" ? "Boarding" : "Drop-off"}</p>
                  <p className="text-xs text-ink-muted">
                    {v.ticketCode || "Unknown ticket"} · {formatDateTime(v.createdAt)}
                  </p>
                </div>
                <Badge tone={v.result === "ACCEPTED" ? "success" : "danger"}>{v.result}</Badge>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-white p-4 text-sm text-ink-muted">
            No scans yet.
          </div>
        )}
      </section>
    </div>
  );
}
