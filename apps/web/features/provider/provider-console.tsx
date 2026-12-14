"use client";

import {
  Bus,
  Car,
  CheckCircle2,
  Clock3,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Users,
  X
} from "lucide-react";
import { useMemo, useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type {
  Route,
  Station,
  TransportCategory,
  TransportProvider,
  TransportService,
  TransportServiceStatus
} from "@/lib/types";
import { formatNaira, timeAgo } from "@/lib/format";
import { Alert, Badge, Button, Card, CardBody, EmptyState, Input, SectionTitle, Select, Skeleton } from "@/components/ui";

const CATEGORY_LABELS: Record<TransportCategory, string> = {
  CAMPUS_BUS: "Campus bus",
  TOWN_GBORO: "Town-Gboro",
  CAB: "Cab",
  KEKE: "Keke",
  OTHER: "Other"
};

const CATEGORY_OPTIONS = Object.keys(CATEGORY_LABELS) as TransportCategory[];

const STATUS_LABELS: Record<TransportServiceStatus, string> = {
  AVAILABLE: "Available",
  LIMITED: "Limited",
  UNAVAILABLE: "Unavailable"
};

/**
 * ProviderConsole is the authorised operator/coordinator interface for
 * maintaining transport providers, services and reported availability.
 * Operators only ever see their own provider; coordinators and admins can
 * switch between all providers.
 */
export function ProviderConsole() {
  const { user } = useAuth();
  const canManageAll = user?.role === "COORDINATOR" || user?.role === "ADMIN";

  const { data, loading, error, reload } = useAsync(async () => {
    const [profile, services, stations, routes] = await Promise.all([
      api.provider.profile(),
      api.provider.services(),
      api.stations.list(),
      api.routes.list()
    ]);
    return {
      profile,
      services: services.services,
      stations: stations.stations,
      routes: routes.routes
    };
  }, [], { cacheKey: "provider-console" });

  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [creatingProvider, setCreatingProvider] = useState(false);
  const [addingService, setAddingService] = useState(false);

  const providers = data?.profile.providers ?? [];
  const activeProvider: TransportProvider | undefined = canManageAll
    ? providers.find((p) => p.id === selectedProviderId) ?? providers[0]
    : data?.profile.provider ?? undefined;
  const services = (data?.services ?? []).filter((s) => !activeProvider || s.providerId === activeProvider.id);

  if (loading && !data) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <Alert tone="danger" title="Couldn't load provider data">
        {error.message}{" "}
        <button onClick={reload} className="font-semibold underline">
          Retry
        </button>
      </Alert>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#176B52]">Provider console</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[#202923]">Transport availability</h1>
          <p className="mt-1 text-sm text-[#647067]">
            {canManageAll
              ? "Manage any participating provider, verify fares and report availability."
              : "Manage your provider's services and report availability."}
          </p>
        </div>
        <button
          onClick={reload}
          aria-label="Refresh"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#D9E3D8] text-[#647067] hover:bg-[#EAF2ED]"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {error && (
        <Alert tone="danger" title="Some data may be out of date">
          {error.message}
        </Alert>
      )}

      {!activeProvider ? (
        <Card>
          <CardBody className="space-y-3">
            <EmptyState
              icon={Bus}
              title="No transport provider yet"
              description="Register the provider you operate for. Coordinators can then verify fares and you can list services."
            />
            {creatingProvider ? (
              <ProviderForm
                canManageAll={canManageAll}
                onDone={() => {
                  setCreatingProvider(false);
                  reload();
                }}
                onCancel={() => setCreatingProvider(false)}
              />
            ) : (
              <Button fullWidth onClick={() => setCreatingProvider(true)}>
                <Plus className="h-4 w-4" /> Register a provider
              </Button>
            )}
          </CardBody>
        </Card>
      ) : (
        <>
          <Card>
            <CardBody className="space-y-3">
              {canManageAll && providers.length > 0 && (
                <Select
                  label="Provider"
                  name="provider"
                  value={activeProvider.id}
                  onChange={(event) => setSelectedProviderId(event.target.value)}
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              )}
              <ProviderSummary
                provider={activeProvider}
                canManageAll={canManageAll}
                onUpdated={reload}
                onNewProvider={canManageAll ? () => setCreatingProvider(true) : undefined}
              />
            </CardBody>
          </Card>

          {creatingProvider && (
            <Card>
              <CardBody>
                <ProviderForm
                  canManageAll={canManageAll}
                  onDone={() => {
                    setCreatingProvider(false);
                    reload();
                  }}
                  onCancel={() => setCreatingProvider(false)}
                />
              </CardBody>
            </Card>
          )}

          <section>
            <SectionTitle
              action={
                <Button size="sm" onClick={() => setAddingService((open) => !open)} variant={addingService ? "secondary" : "primary"}>
                  {addingService ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {addingService ? "Close" : "Add service"}
                </Button>
              }
            >
              Services ({services.length})
            </SectionTitle>

            {addingService && (
              <Card className="mb-3">
                <CardBody>
                  <AddServiceForm
                    providerId={activeProvider.id}
                    stations={data?.stations ?? []}
                    routes={data?.routes ?? []}
                    onDone={() => {
                      setAddingService(false);
                      reload();
                    }}
                  />
                </CardBody>
              </Card>
            )}

            {services.length === 0 ? (
              <EmptyState
                icon={Bus}
                title="No services listed"
                description="Add the routes and destinations this provider serves, then report their availability."
              />
            ) : (
              <div className="space-y-3">
                {services.map((service) => (
                  <ServiceRow key={service.id} service={service} canVerify={canManageAll} onUpdated={reload} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ------------------------------ Provider ------------------------------ */

function ProviderSummary({
  provider,
  canManageAll,
  onUpdated,
  onNewProvider
}: {
  provider: TransportProvider;
  canManageAll: boolean;
  onUpdated: () => void;
  onNewProvider?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-base font-bold text-[#202923]">
            {provider.name}
            {provider.isDemo && <Badge tone="neutral">Demo data</Badge>}
            {!provider.active && <Badge tone="danger">Inactive</Badge>}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#647067]">
            {provider.description || "No description yet."}
          </p>
          <p className="mt-1 text-[10px] text-[#647067]">
            {provider.serviceCount} active service{provider.serviceCount === 1 ? "" : "s"}
            {provider.categories.length > 0 && ` · ${provider.categories.map((c) => CATEGORY_LABELS[c]).join(", ")}`}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {onNewProvider && (
            <Button size="sm" variant="ghost" onClick={onNewProvider} aria-label="Create another provider">
              <Plus className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => setEditing((open) => !open)}>
            <Pencil className="h-3 w-3" /> {editing ? "Close" : "Edit"}
          </Button>
        </div>
      </div>
      {editing && (
        <div className="mt-3 border-t border-[#E9EDE5] pt-3">
          <ProviderEditForm provider={provider} canManageAll={canManageAll} onDone={() => { setEditing(false); onUpdated(); }} />
        </div>
      )}
    </div>
  );
}

function ProviderEditForm({
  provider,
  canManageAll,
  onDone
}: {
  provider: TransportProvider;
  canManageAll: boolean;
  onDone: () => void;
}) {
  const [name, setName] = useState(provider.name);
  const [description, setDescription] = useState(provider.description);
  const [contactPhone, setContactPhone] = useState(provider.contactPhone);
  const [active, setActive] = useState(provider.active);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api.provider.updateProvider(provider.id, {
        name: name.trim(),
        description: description.trim(),
        contactPhone: contactPhone.trim(),
        ...(canManageAll ? { active } : {})
      });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not save the provider.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Input label="Provider name" name="providerName" value={name} onChange={(e) => setName(e.target.value)} />
      <Input
        label="Description"
        name="providerDescription"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="What kind of transport do you run?"
      />
      <Input
        label="Contact phone (optional)"
        name="providerPhone"
        value={contactPhone}
        onChange={(e) => setContactPhone(e.target.value)}
        placeholder="e.g. 0803 000 0000"
      />
      {canManageAll && (
        <label className="flex items-center gap-2 text-sm font-medium text-[#202923]">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 rounded border-[#D9E3D8]" />
          Provider is active and listed to students
        </label>
      )}
      {err && <p className="text-xs font-medium text-[#C43D3D]">{err}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} loading={busy} disabled={name.trim().length < 2}>
          Save provider
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ProviderForm({
  canManageAll,
  onDone,
  onCancel
}: {
  canManageAll: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    setBusy(true);
    setErr("");
    try {
      await api.provider.createProvider({
        name: name.trim(),
        description: description.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined
      });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not create the provider.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Input label="Provider name" name="newProviderName" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Campus Shuttle" />
      <Input label="Description (optional)" name="newProviderDescription" value={description} onChange={(e) => setDescription(e.target.value)} />
      <Input label="Contact phone (optional)" name="newProviderPhone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
      {canManageAll && (
        <p className="text-[11px] text-[#647067]">Coordinators create providers without linking them to an operator account.</p>
      )}
      {err && <p className="text-xs font-medium text-[#C43D3D]">{err}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={submit} loading={busy} disabled={name.trim().length < 2}>
          Register provider
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------- Services ------------------------------ */

function AddServiceForm({
  providerId,
  stations,
  routes,
  onDone
}: {
  providerId: string;
  stations: Station[];
  routes: Route[];
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<TransportCategory>("CAMPUS_BUS");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [routeId, setRouteId] = useState("");
  const [fare, setFare] = useState("");
  const [capacity, setCapacity] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const matchingRoutes = useMemo(
    () => routes.filter((r) => (!origin || r.originStationId === origin) && (!destination || r.destinationStationId === destination)),
    [routes, origin, destination]
  );

  async function submit() {
    setBusy(true);
    setErr("");
    try {
      await api.provider.createService({
        providerId,
        name: name.trim(),
        category,
        originStationId: origin,
        destinationStationId: destination,
        routeId: routeId || undefined,
        fareKobo: parseFare(fare),
        capacity: capacity ? Number(capacity) : undefined
      });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not add the service.");
    } finally {
      setBusy(false);
    }
  }

  const valid = name.trim().length >= 2 && origin && destination && origin !== destination;

  return (
    <div className="space-y-3">
      <p className="text-sm font-bold text-[#202923]">New transport option</p>
      <Input label="Service name" name="serviceName" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Main Gate to Awolowo" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Category" name="serviceCategory" value={category} onChange={(e) => setCategory(e.target.value as TransportCategory)}>
          {CATEGORY_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
        <Select
          label="Boarding station"
          name="serviceOrigin"
          value={origin}
          onChange={(e) => {
            setOrigin(e.target.value);
            setRouteId("");
          }}
        >
          <option value="">Select station</option>
          {stations.filter((s) => s.active).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select
          label="Destination"
          name="serviceDestination"
          value={destination}
          onChange={(e) => {
            setDestination(e.target.value);
            setRouteId("");
          }}
        >
          <option value="">Select destination</option>
          {stations.filter((s) => s.active && s.id !== origin).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select label="Linked route (optional)" name="serviceRoute" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          <option value="">No linked route</option>
          {matchingRoutes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <Input
          label="Fare in naira (optional)"
          name="serviceFare"
          type="number"
          min={0}
          step="0.01"
          value={fare}
          onChange={(e) => setFare(e.target.value)}
          hint="A coordinator must verify the fare before students see it."
        />
        <Input
          label="Approx. capacity per vehicle (optional)"
          name="serviceCapacity"
          type="number"
          min={1}
          max={500}
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
        />
      </div>
      {err && <p className="text-xs font-medium text-[#C43D3D]">{err}</p>}
      <Button size="sm" onClick={submit} loading={busy} disabled={!valid}>
        <Plus className="h-3.5 w-3.5" /> Add service
      </Button>
    </div>
  );
}

function ServiceRow({
  service,
  canVerify,
  onUpdated
}: {
  service: TransportService;
  canVerify: boolean;
  onUpdated: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [vehicles, setVehicles] = useState(String(service.vehiclesAvailable));
  const [status, setStatus] = useState<TransportServiceStatus>(service.reportedStatus);
  const [capacity, setCapacity] = useState(service.capacity != null ? String(service.capacity) : "");
  const [note, setNote] = useState(service.statusNote);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [err, setErr] = useState("");

  async function saveStatus() {
    setBusy(true);
    setErr("");
    setMessage("");
    try {
      await api.provider.updateStatus(service.id, {
        vehiclesAvailable: Math.max(0, Math.floor(Number(vehicles) || 0)),
        serviceStatus: status,
        capacity: capacity ? Number(capacity) : undefined,
        statusNote: note.trim()
      });
      setMessage("Availability updated.");
      onUpdated();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not update availability.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyFare() {
    setBusy(true);
    setErr("");
    try {
      await api.provider.updateService(service.id, { fareVerified: true });
      onUpdated();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not verify the fare.");
    } finally {
      setBusy(false);
    }
  }

  const Icon = service.category === "CAB" || service.category === "KEKE" ? Car : Bus;
  const stale = service.freshness === "STALE" || service.freshness === "NO_DATA";

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#EAF2ED] text-[#176B52]">
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#202923]">{service.name}</p>
              <p className="truncate text-[11px] text-[#647067]">
                {service.originStationName} → {service.destinationStationName} · {CATEGORY_LABELS[service.category]}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge tone={service.availability === "AVAILABLE" ? "success" : service.availability === "LIMITED" ? "warn" : service.availability === "UNAVAILABLE" ? "danger" : "outline"}>
              {service.availability === "UNKNOWN" ? "Unknown" : service.availability.charAt(0) + service.availability.slice(1).toLowerCase()}
            </Badge>
            {!service.active && <Badge tone="danger">Inactive</Badge>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#647067]">
          <span className="flex items-center gap-1">
            <Users className="h-3 w-3" /> {service.vehiclesAvailable} vehicle{service.vehiclesAvailable === 1 ? "" : "s"}
          </span>
          <span className="flex items-center gap-1">
            <Clock3 className="h-3 w-3" /> Updated {timeAgo(service.statusUpdatedAt)}
          </span>
          {service.capacity != null && <span>Capacity ~{service.capacity}</span>}
          <span className="flex items-center gap-1">
            <ShieldCheck className={`h-3 w-3 ${service.fareVerified ? "text-[#16804A]" : ""}`} />
            {service.fareKobo != null && service.fareVerified
              ? `${formatNaira(service.fareKobo)} fare (verified)`
              : service.fareKobo != null
                ? `${formatNaira(service.fareKobo)} fare (unverified)`
                : "No fare listed"}
          </span>
        </div>

        {stale && (
          <p className="flex items-start gap-1.5 rounded-lg bg-[#FFF3D9] px-2.5 py-2 text-[11px] font-medium text-[#A9650B]">
            <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
            Students currently see this as unknown because the status has not been updated recently.
          </p>
        )}

        <div className="grid gap-2 sm:grid-cols-[110px_150px_110px_1fr]">
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#647067]">Vehicles</span>
            <input
              type="number"
              min={0}
              max={500}
              value={vehicles}
              onChange={(e) => setVehicles(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D9E3D8] px-2.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#647067]">Service status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TransportServiceStatus)}
              className="h-10 w-full rounded-[10px] border border-[#D9E3D8] bg-white px-2.5 text-sm"
            >
              {(Object.keys(STATUS_LABELS) as TransportServiceStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#647067]">Capacity</span>
            <input
              type="number"
              min={1}
              max={500}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="?"
              className="h-10 w-full rounded-[10px] border border-[#D9E3D8] px-2.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#647067]">Note (optional)</span>
            <input
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. two buses loading"
              className="h-10 w-full rounded-[10px] border border-[#D9E3D8] px-2.5 text-sm"
            />
          </label>
        </div>

        {err && <p className="text-xs font-medium text-[#C43D3D]">{err}</p>}
        {message && (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#16804A]">
            <CheckCircle2 className="h-3.5 w-3.5" /> {message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={saveStatus} loading={busy}>
            Save availability
          </Button>
          {service.fareKobo != null && !service.fareVerified && (
            canVerify ? (
              <Button size="sm" variant="secondary" onClick={verifyFare} loading={busy}>
                <ShieldCheck className="h-3.5 w-3.5" /> Verify fare
              </Button>
            ) : (
              <span className="text-[11px] font-medium text-[#A9650B]">Fare awaiting coordinator verification</span>
            )
          )}
          <Button size="sm" variant="ghost" onClick={() => setEditing((open) => !open)}>
            <Pencil className="h-3 w-3" /> {editing ? "Close details" : "Edit details"}
          </Button>
        </div>

        {editing && (
          <div className="border-t border-[#E9EDE5] pt-3">
            <ServiceDetailsForm service={service} canVerify={canVerify} onDone={() => { setEditing(false); onUpdated(); }} />
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function ServiceDetailsForm({
  service,
  canVerify,
  onDone
}: {
  service: TransportService;
  canVerify: boolean;
  onDone: () => void;
}) {
  const [fare, setFare] = useState(service.fareKobo != null ? (service.fareKobo / 100).toFixed(2) : "");
  const [capacity, setCapacity] = useState(service.capacity != null ? String(service.capacity) : "");
  const [active, setActive] = useState(service.active);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true);
    setErr("");
    try {
      const fareKobo = parseFare(fare);
      await api.provider.updateService(service.id, {
        ...(fareKobo !== undefined ? { fareKobo } : service.fareKobo != null ? { clearFare: true } : {}),
        capacity: capacity ? Number(capacity) : undefined,
        active
      });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not update the service.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Fare in naira"
          name="detailFare"
          type="number"
          min={0}
          step="0.01"
          value={fare}
          onChange={(e) => setFare(e.target.value)}
          hint={service.fareVerified ? "Changing the fare removes its verification." : undefined}
        />
        <Input
          label="Approx. capacity"
          name="detailCapacity"
          type="number"
          min={1}
          max={500}
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
        />
      </div>
      <label className="flex items-center gap-2 text-sm font-medium text-[#202923]">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 rounded border-[#D9E3D8]" />
        Listed to students
      </label>
      {!canVerify && <p className="text-[11px] text-[#647067]">Only coordinators or admins can verify a fare.</p>}
      {err && <p className="text-xs font-medium text-[#C43D3D]">{err}</p>}
      <Button size="sm" onClick={save} loading={busy}>
        Save details
      </Button>
    </div>
  );
}

/* ------------------------------- helpers ------------------------------- */

function parseFare(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const naira = Number(value);
  if (!Number.isFinite(naira) || naira < 0) return undefined;
  return Math.round(naira * 100);
}
