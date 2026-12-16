"use client";

import {
  ArrowRight,
  Bus,
  CircleDollarSign,
  Clock3,
  MapPin,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Users
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { TransportAvailability, TransportCategory, TransportService } from "@/lib/types";
import { timeAgo } from "@/lib/format";
import { Alert, Skeleton, cn } from "@/components/ui";

const CATEGORY_LABELS: Record<TransportCategory, string> = {
  CAMPUS_BUS: "Campus bus",
  TOWN_GBORO: "Town-Gboro",
  CAB: "Cab",
  KEKE: "Keke",
  OTHER: "Other"
};

const CATEGORY_ORDER: TransportCategory[] = ["CAMPUS_BUS", "TOWN_GBORO", "CAB", "KEKE", "OTHER"];

const AVAILABILITY: Record<TransportAvailability, { label: string; tone: string; dot: string }> = {
  AVAILABLE: { label: "Available", tone: "text-[#16804A]", dot: "bg-[#16804A]" },
  LIMITED: { label: "Limited", tone: "text-[#A9650B]", dot: "bg-[#A9650B]" },
  UNAVAILABLE: { label: "Unavailable", tone: "text-[#C43D3D]", dot: "bg-[#C43D3D]" },
  UNKNOWN: { label: "Status unknown", tone: "text-[#647067]", dot: "bg-[#647067]" }
};

export default function TransportDiscoveryPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const [services, stations] = await Promise.all([api.transport.services(), api.stations.list()]);
    return { services: services.services, stations: stations.stations };
  }, [], { cacheKey: "transport" });

  const [category, setCategory] = useState<"ALL" | TransportCategory>("ALL");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");

  const services = data?.services ?? [];
  const stationName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data?.stations ?? []) map.set(s.id, s.name);
    return map;
  }, [data]);

  const origins = useMemo(() => {
    const ids = new Set(services.map((s) => s.originStationId));
    return [...ids]
      .map((id) => ({ id, name: stationName.get(id) ?? "Station" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [services, stationName]);

  const destinations = useMemo(() => {
    const ids = new Set(
      services.filter((s) => !origin || s.originStationId === origin).map((s) => s.destinationStationId)
    );
    return [...ids]
      .map((id) => ({ id, name: stationName.get(id) ?? "Station" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [services, origin, stationName]);

  const categoriesPresent = CATEGORY_ORDER.filter((cat) => services.some((s) => s.category === cat));
  const filtered = services.filter(
    (s) =>
      (category === "ALL" || s.category === category) &&
      (!origin || s.originStationId === origin) &&
      (!destination || s.destinationStationId === destination)
  );
  const groups = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    services: filtered.filter((s) => s.category === cat)
  })).filter((g) => g.services.length > 0);

  const providerCount = new Set(services.map((s) => s.providerId)).size;
  const availableNow = services.filter((s) => s.availability === "AVAILABLE").length;
  const staleCount = services.filter((s) => s.freshness === "STALE" || s.freshness === "NO_DATA").length;
  const hasFilters = category !== "ALL" || origin !== "" || destination !== "";

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Getting around</h1>
          <p className="mt-1 max-w-[520px] text-sm leading-relaxed text-[#647067]">
            Campus buses, Town-Gboro shuttles, cabs and keke. Availability is what each provider last
            reported; fares appear only once verified.
          </p>
        </div>
        <button
          type="button"
          onClick={reload}
          aria-label="Refresh transport options"
          className="focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#D9E3D8] bg-white text-[#647067] hover:text-[#176B52]"
        >
          <RefreshCw aria-hidden className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </header>

      {error && (
        <Alert tone="danger" title="Couldn't load transport options">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      <section
        aria-labelledby="transport-summary"
        className="relative overflow-hidden rounded-[20px] bg-[#202923] px-5 py-5 text-white"
      >
        <div
          aria-hidden
          className="absolute -right-12 -top-16 h-40 w-40 rounded-full border-[26px] border-[#B8D96B]/15"
        />
        <p id="transport-summary" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B8D96B]">
          Campus mobility
        </p>
        <p className="relative mt-2 max-w-[430px] text-[22px] font-bold leading-tight tracking-[-0.03em]">
          {availableNow > 0
            ? `${availableNow} service${availableNow === 1 ? "" : "s"} running now.`
            : "Check what's running now."}
        </p>
        <p className="relative mt-2 text-sm text-white/70">
          {providerCount} provider{providerCount === 1 ? "" : "s"} · {services.length} service
          {services.length === 1 ? "" : "s"} listed
          {staleCount > 0 ? ` · ${staleCount} need a status update` : ""}
        </p>
      </section>

      {staleCount > 0 && (
        <p
          id="stale-notice"
          className="flex items-start gap-2 rounded-[12px] bg-[#FFF3D9] px-4 py-3 text-sm leading-relaxed text-[#7A4A08]"
        >
          <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {staleCount === services.length
              ? "No provider has updated their status recently. Availability is unknown until they report again - confirm at the station."
              : `${staleCount} service${staleCount === 1 ? "" : "s"} haven't been updated recently. Their availability is shown as unknown until the provider reports again.`}
          </span>
        </p>
      )}

      <section aria-label="Filter transport options" className="space-y-3">
        {categoriesPresent.length > 1 && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            <FilterChip label="All" active={category === "ALL"} onClick={() => setCategory("ALL")} />
            {categoriesPresent.map((cat) => (
              <FilterChip
                key={cat}
                label={CATEGORY_LABELS[cat]}
                active={category === cat}
                onClick={() => setCategory(cat)}
              />
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#647067]">From</span>
            <select
              value={origin}
              onChange={(event) => {
                setOrigin(event.target.value);
                setDestination("");
              }}
              className="focus-ring h-11 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-3 text-sm font-medium text-[#202923]"
            >
              <option value="">Any station</option>
              {origins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#647067]">To</span>
            <select
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
              className="focus-ring h-11 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-3 text-sm font-medium text-[#202923]"
            >
              <option value="">Any destination</option>
              {destinations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <div aria-live="polite" className="sr-only">
        {loading
          ? "Loading transport options."
          : `${filtered.length} transport option${filtered.length === 1 ? "" : "s"} shown.`}
      </div>

      <div aria-busy={loading} className="space-y-5">
        {loading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-36 rounded-[16px]" />
            <Skeleton className="h-36 rounded-[16px]" />
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[#D9E3D8] bg-white px-6 py-12 text-center">
            <Bus aria-hidden className="mx-auto h-6 w-6 text-[#647067]" />
            <p className="mt-3 text-sm font-semibold text-[#202923]">
              {services.length === 0 ? "No transport services listed yet" : "No services match these filters"}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-[#647067]">
              {services.length === 0
                ? "Providers add their services from the operator console. Check back later."
                : "Try a different station or category."}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setCategory("ALL");
                  setOrigin("");
                  setDestination("");
                }}
                className="focus-ring mt-3 rounded-full px-3 py-2 text-sm font-semibold text-[#176B52] underline"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.category} aria-labelledby={`cat-${group.category}`}>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 id={`cat-${group.category}`} className="text-base font-semibold text-[#202923]">
                  {CATEGORY_LABELS[group.category]}
                </h2>
                <span className="text-xs text-[#647067]">
                  {group.services.length} option{group.services.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="space-y-2.5">
                {group.services.map((service) => (
                  <ServiceCard key={service.id} service={service} />
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      <p className="pb-2 text-xs leading-relaxed text-[#647067]">
        Availability and vehicle counts are provider-reported and may be out of date. Confirm at the
        boarding point.
      </p>
    </div>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "focus-ring h-10 shrink-0 rounded-full px-4 text-xs font-semibold transition-colors",
        active
          ? "bg-[#176B52] text-white"
          : "border border-[#D9E3D8] bg-white text-[#647067] hover:border-[#B8D96B] hover:text-[#202923]"
      )}
    >
      {label}
    </button>
  );
}

function ServiceCard({ service }: { service: TransportService }) {
  const availability = AVAILABILITY[service.availability];
  const stale = service.freshness === "STALE" || service.freshness === "NO_DATA";

  const fare =
    service.fareKobo != null && service.fareVerified
      ? new Intl.NumberFormat("en-NG", {
          style: "currency",
          currency: "NGN",
          maximumFractionDigits: 0
        }).format(service.fareKobo / 100)
      : "Fare not verified";

  const vehicles =
    service.vehiclesAvailable > 0
      ? `${service.vehiclesAvailable} vehicle${service.vehiclesAvailable === 1 ? "" : "s"}`
      : "No vehicles reported";

  return (
    <article className="rounded-[16px] border border-[#D9E3D8] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-[#202923]">{service.providerName}</h3>
          <p className="mt-0.5 truncate text-xs text-[#647067]">{service.name}</p>
        </div>
        <span className={cn("flex shrink-0 items-center gap-1.5 text-[11px] font-semibold", availability.tone)}>
          <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", availability.dot)} />
          {availability.label}
        </span>
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-[#202923]">
        <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#176B52]" />
        <span className="truncate">{service.originStationName}</span>
        <ArrowRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#647067]" />
        <span className="sr-only">to</span>
        <span className="truncate">{service.destinationStationName}</span>
      </p>

      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#647067]">
        <li className="flex items-center gap-1.5">
          {service.fareKobo != null && service.fareVerified ? (
            <ShieldCheck aria-hidden className="h-3.5 w-3.5 text-[#16804A]" />
          ) : (
            <CircleDollarSign aria-hidden className="h-3.5 w-3.5" />
          )}
          {fare}
        </li>
        <li className="flex items-center gap-1.5">
          <Users aria-hidden className="h-3.5 w-3.5" />
          {vehicles}
          {service.capacity != null ? ` · ~${service.capacity} seats` : ""}
        </li>
        <li className={cn("flex items-center gap-1.5", stale && "font-medium text-[#A9650B]")}>
          <Clock3 aria-hidden className="h-3.5 w-3.5" />
          {service.statusUpdatedAt ? `Updated ${timeAgo(service.statusUpdatedAt)}` : "Never updated"}
        </li>
      </ul>

      {service.statusNote && !stale && (
        <p className="mt-2 text-xs leading-relaxed text-[#647067]">{service.statusNote}</p>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E9EDE5] pt-3">
        <Link
          href={`/app/stations?station=${service.originStationId}`}
          className="focus-ring -my-1 flex min-h-11 items-center gap-1 rounded text-xs font-semibold text-[#176B52]"
        >
          Queue at {service.originStationName}
          <ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </Link>
        {service.providerIsDemo && <span className="text-[10px] font-medium text-[#647067]">Demo data</span>}
      </div>
    </article>
  );
}
