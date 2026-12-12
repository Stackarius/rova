"use client";

import { Bus, Home, MapPin, Pencil, Plus, X } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Station, Vehicle } from "@/lib/types";
import { vehicleStatus } from "@/lib/status";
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

export default function AdminVehiclesPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [vehicles, stations] = await Promise.all([api.vehicles.list(), api.stations.list()]);
    return { vehicles: vehicles.vehicles, stations: stations.stations };
  }, []);

  const [form, setForm] = useState({ registrationNumber: "", capacity: "18", homeStationId: "" });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const capacity = Number(form.capacity);
    if (!form.registrationNumber || !form.homeStationId || !Number.isFinite(capacity) || capacity <= 0) {
      setFormError("Registration, capacity and home station are required.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await api.admin.createVehicle({
        registrationNumber: form.registrationNumber,
        capacity: Math.floor(capacity),
        homeStationId: form.homeStationId
      });
      setForm({ registrationNumber: "", capacity: "18", homeStationId: "" });
      reload();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create vehicle.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <ScreenHeader title="Vehicles" subtitle="Register buses and set their permanent home station." />

      {error && <Alert tone="danger">{error.message}</Alert>}

      <Card>
        <CardBody>
          <form onSubmit={onSubmit} className="space-y-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Plus className="h-4 w-4" /> Add a bus
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Registration"
                name="registrationNumber"
                required
                value={form.registrationNumber}
                onChange={(e) => setForm((f) => ({ ...f, registrationNumber: e.target.value.toUpperCase() }))}
                placeholder="ROVA-BUS-07"
              />
              <Input
                label="Capacity"
                name="capacity"
                type="number"
                min={1}
                required
                value={form.capacity}
                onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))}
              />
              <Select
                label="Home station"
                name="homeStationId"
                required
                value={form.homeStationId}
                onChange={(e) => setForm((f) => ({ ...f, homeStationId: e.target.value }))}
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
            {formError && <p className="text-xs text-danger">{formError}</p>}
            <Button type="submit" loading={busy}>
              Add bus
            </Button>
          </form>
        </CardBody>
      </Card>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {data?.vehicles.map((v) => {
            const s = vehicleStatus(v.status);
            return (
              <Card key={v.id}>
                <CardBody className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-secondary">
                        <Bus className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold">{v.registrationNumber}</p>
                        <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                          <span>{v.capacity} seats</span>
                          <span className="flex items-center gap-0.5">
                            <Home className="h-3 w-3" /> {v.homeStationName}
                          </span>
                          <span className="flex items-center gap-0.5">
                            <MapPin className="h-3 w-3" /> {v.currentStationName}
                          </span>
                        </p>
                      </div>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  <VehicleEditor vehicle={v} stations={data?.stations ?? []} onChanged={reload} />
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function VehicleEditor({
  vehicle,
  stations,
  onChanged
}: {
  vehicle: Vehicle;
  stations: Station[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [capacity, setCapacity] = useState(String(vehicle.capacity));
  const [homeStationId, setHomeStationId] = useState(vehicle.homeStationId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    const cap = Number(capacity);
    if (!Number.isFinite(cap) || cap <= 0) {
      setErr("Capacity must be a positive number.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await api.admin.updateVehicle(vehicle.id, { capacity: Math.floor(cap), homeStationId });
      setOpen(false);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not update vehicle.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Pencil className="h-3.5 w-3.5" /> Edit
      </Button>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface-muted p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Input
          label="Capacity"
          name={`capacity-${vehicle.id}`}
          type="number"
          min={1}
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
          className="h-10 text-sm"
        />
        <Select
          label="Home station"
          name={`home-${vehicle.id}`}
          value={homeStationId}
          onChange={(e) => setHomeStationId(e.target.value)}
          className="h-10 text-sm"
          disabled={Boolean(vehicle.activeDeploymentId)}
          hint={
            vehicle.activeDeploymentId
              ? "Home is locked while a transfer is active."
              : "If the bus is at its old home, it moves with the change."
          }
        >
          {stations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </div>
      {err && <p className="text-xs text-danger">{err}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} loading={busy}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          <X className="h-3.5 w-3.5" /> Cancel
        </Button>
      </div>
    </div>
  );
}
