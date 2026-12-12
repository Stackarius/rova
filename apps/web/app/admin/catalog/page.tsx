"use client";

import { Plus, Route as RouteIcon } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Route, Station, TicketPrice } from "@/lib/types";
import { formatNaira } from "@/lib/format";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Divider,
  Input,
  ScreenHeader,
  Select,
  Skeleton,
  Textarea
} from "@/components/ui";

export default function AdminCatalogPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [stations, prices, routes] = await Promise.all([
      api.stations.list(),
      api.ticketPrices.list(true),
      api.routes.list()
    ]);
    return { stations: stations.stations, prices: prices.ticketPrices, routes: routes.routes };
  }, []);

  return (
    <div className="space-y-6">
      <ScreenHeader title="Catalog" subtitle="Stations, routes and ticket prices." />

      {error && <Alert tone="danger">{error.message}</Alert>}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Stations</h2>
        {loading ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : (
          <div className="space-y-2">
            {data?.stations.map((s) => (
              <StationRow key={s.id} station={s} onChanged={reload} />
            ))}
          </div>
        )}
        <CreateStationForm onCreated={reload} />
      </section>

      <Divider />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Routes</h2>
        {loading ? (
          <Skeleton className="h-20 w-full rounded-2xl" />
        ) : data && data.routes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line bg-surface-muted p-4 text-sm text-ink-muted">
            No routes yet. Add one to describe a station-to-station connection.
          </p>
        ) : (
          <div className="space-y-2">
            {data?.routes.map((rt) => (
              <RouteRow key={rt.id} route={rt} onChanged={reload} />
            ))}
          </div>
        )}
        <CreateRouteForm stations={data?.stations ?? []} onCreated={reload} />
      </section>

      <Divider />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Ticket prices</h2>
        {loading ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : (
          <div className="space-y-2">
            {data?.prices.map((p) => (
              <PriceRow key={p.id} price={p} onChanged={reload} />
            ))}
          </div>
        )}
        <CreatePriceForm onCreated={reload} />
      </section>
    </div>
  );
}

function RouteRow({ route, onChanged }: { route: Route; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function toggle() {
    setBusy(true);
    setErr("");
    try {
      await api.admin.updateRoute(route.id, { active: !route.active });
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardBody className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
            <RouteIcon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            {route.name}
          </p>
          <p className="truncate text-xs text-ink-muted">
            {route.originStationName} → {route.destinationStationName}
          </p>
          {err && <p className="text-xs text-danger">{err}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge tone={route.active ? "success" : "neutral"}>
            {route.active ? "Active" : "Inactive"}
          </Badge>
          <Button size="sm" variant="secondary" onClick={toggle} loading={busy}>
            {route.active ? "Deactivate" : "Activate"}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function CreateRouteForm({ stations, onCreated }: { stations: Station[]; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", originStationId: "", destinationStationId: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api.admin.createRoute(form);
      setForm({ name: "", originStationId: "", destinationStationId: "" });
      setOpen(false);
      onCreated();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : "Could not create route.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add route
      </Button>
    );
  }
  const activeStations = stations.filter((s) => s.active);
  return (
    <Card>
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <Input
            label="Route name"
            name="routeName"
            required
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Main Gate → Awolowo Hall"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Origin"
              name="originStationId"
              required
              value={form.originStationId}
              onChange={(e) => setForm((f) => ({ ...f, originStationId: e.target.value }))}
            >
              <option value="">Select origin</option>
              {activeStations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select
              label="Destination"
              name="destinationStationId"
              required
              value={form.destinationStationId}
              onChange={(e) => setForm((f) => ({ ...f, destinationStationId: e.target.value }))}
            >
              <option value="">Select destination</option>
              {activeStations
                .filter((s) => s.id !== form.originStationId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </div>
          {err && <p className="text-xs text-danger">{err}</p>}
          <div className="flex gap-2">
            <Button
              type="submit"
              loading={busy}
              disabled={!form.name || !form.originStationId || !form.destinationStationId}
            >
              Create route
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function StationRow({ station, onChanged }: { station: Station; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function toggle() {
    setBusy(true);
    setErr("");
    try {
      await api.admin.updateStation(station.id, { active: !station.active });
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardBody className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">
            {station.name} <span className="font-mono text-xs text-ink-muted">{station.code}</span>
          </p>
          <p className="text-xs text-ink-muted">{station.description}</p>
          {err && <p className="text-xs text-danger">{err}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={station.active ? "success" : "neutral"}>{station.active ? "Active" : "Inactive"}</Badge>
          <Button size="sm" variant="secondary" onClick={toggle} loading={busy}>
            {station.active ? "Deactivate" : "Activate"}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function PriceRow({ price, onChanged }: { price: TicketPrice; onChanged: () => void }) {
  const [naira, setNaira] = useState((price.amountKobo / 100).toString());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function saveAmount() {
    const n = Number(naira);
    if (!Number.isFinite(n) || n <= 0) {
      setErr("Enter a valid amount.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await api.admin.updatePrice(price.id, { amountKobo: Math.round(n * 100) });
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle() {
    setBusy(true);
    setErr("");
    try {
      await api.admin.updatePrice(price.id, { active: !price.active });
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardBody className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">{price.name}</p>
            <p className="text-xs text-ink-muted">{price.description}</p>
            <p className="mt-0.5 text-sm font-semibold">{formatNaira(price.amountKobo)}</p>
          </div>
          <Badge tone={price.active ? "success" : "neutral"}>{price.active ? "Active" : "Inactive"}</Badge>
        </div>
        <div className="flex items-end gap-2">
          <div className="w-40">
            <Input
              label="Amount (₦)"
              name={`amount-${price.id}`}
              type="number"
              step="0.01"
              min="0"
              value={naira}
              onChange={(e) => setNaira(e.target.value)}
              className="h-10 text-sm"
            />
          </div>
          <Button size="sm" onClick={saveAmount} loading={busy} disabled={Number(naira) * 100 === price.amountKobo}>
            Update
          </Button>
          <Button size="sm" variant="secondary" onClick={toggle} loading={busy}>
            {price.active ? "Deactivate" : "Activate"}
          </Button>
        </div>
        {err && <p className="text-xs text-danger">{err}</p>}
      </CardBody>
    </Card>
  );
}

function CreateStationForm({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api.admin.createStation(form);
      setForm({ name: "", code: "", description: "" });
      setOpen(false);
      onCreated();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : "Could not create station.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add station
      </Button>
    );
  }
  return (
    <Card>
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Name"
              name="name"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
            <Input
              label="Code"
              name="code"
              required
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              placeholder="e.g. MAIN-GATE"
            />
          </div>
          <Textarea
            label="Description"
            name="description"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          {err && <p className="text-xs text-danger">{err}</p>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              Create station
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function CreatePriceForm({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", amount: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(form.amount);
    if (!form.name || !Number.isFinite(n) || n <= 0) {
      setErr("Enter a name and a valid amount.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await api.admin.createPrice({
        name: form.name,
        description: form.description,
        amountKobo: Math.round(n * 100)
      });
      setForm({ name: "", description: "", amount: "" });
      setOpen(false);
      onCreated();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : "Could not create ticket price.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add ticket price
      </Button>
    );
  }
  return (
    <Card>
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Name"
              name="name"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
            <Input
              label="Amount (₦)"
              name="amount"
              type="number"
              step="0.01"
              min="0"
              required
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            />
          </div>
          <Textarea
            label="Description"
            name="description"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          {err && <p className="text-xs text-danger">{err}</p>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              Create price
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
