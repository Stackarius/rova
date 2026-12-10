"use client";

import { Bus, Plus } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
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
                placeholder="OAU-BUS-07"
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
              <div key={v.id} className="flex items-center justify-between rounded-xl border border-line bg-white px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-secondary">
                    <Bus className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{v.registrationNumber}</p>
                    <p className="text-xs text-ink-muted">
                      {v.capacity} seats · home {v.homeStationName} · current {v.currentStationName}
                    </p>
                  </div>
                </div>
                <Badge tone={s.tone}>{s.label}</Badge>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
