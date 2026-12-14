"use client";

import {
  ArrowRight,
  Bus,
  Car,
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
import { freshnessLabel, timeAgo } from "@/lib/format";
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
  AVAILABLE: { label: "Available", tone: "bg-[#E8F5EC] text-[#16804A]", dot: "bg-[#16804A]" },
  LIMITED: { label: "Limited", tone: "bg-[#FFF3D9] text-[#A9650B]", dot: "bg-[#A9650B]" },
  UNAVAILABLE: { label: "Unavailable", tone: "bg-[#FCEAEA] text-[#C43D3D]", dot: "bg-[#C43D3D]" },
  UNKNOWN: { label: "Status unknown", tone: "bg-[#E9EDE5] text-[#647067]", dot: "bg-[#647067]" }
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
    return [...ids].map((id) => ({ id, name: stationName.get(id) ?? "Station" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [services, stationName]);

  const destinations = useMemo(() => {
    const ids = new Set(
      services
        .filter((s) => !origin || s.originStationId === origin)
        .map((s) => s.destinationStationId)
    );
    return [...ids].map((id) => ({ id, name: stationName.get(id) ?? "Station" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [services, origin, stationName]);

  const filtered = services.filter(
    (s) =>
      (category === "ALL" || s.category === category) &&
      (!origin || s.originStationId === origin) &&
      (!destination || s.destinationStationId === destination)
  );

  const grouped = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    services: filtered.filter((s) => s.category === cat)
  })).filter((group) => group.services.length > 0);

  const availableNow = services.filter((s) => s.availability === "AVAILABLE").length;
  const staleCount = services.filter((s) => s.freshness === "STALE" || s.freshness === "NO_DATA").length;
  const providerCount = new Set(services.map((s) => s.providerId)).size;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Getting around</h1>
          <p className="mt-1 text-xs text-[#647067]">Transport options, boarding points and live availability.</p>
        </div>
        <button
          type="button"
          onClick={reload}
          aria-label="Refresh transport options"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#D9E3D8] bg-white text-[#647067]"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load transport options">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      <section className="relative overflow-hidden rounded-[22px] bg-[#202923] p-5 text-white">
        <div className="absolute -right-12 -top-16 h-40 w-40 rounded-full border-[26px] border-[#B8D96B]/20" />
        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#B8D96B]">Campus mobility</p>
        <p className="mt-2 max-w-[420px] text-[24px] font-bold leading-[1.05] tracking-[-0.04em]">
          {availableNow > 0 ? `${availableNow} option${availableNow === 1 ? "" : "s"} running now.` : "Check what's running now."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2 text-[10px] font-semibold">
          <span className="rounded-full bg-white/10 px-3 py-1.5">{providerCount} providers</span>
          <span className="rounded-full bg-white/10 px-3 py-1.5">{services.length} services listed</span>
          {staleCount > 0 && (
            <span className="rounded-full bg-[#A9650B]/25 px-3 py-1.5 text-[#F3D9A8]">
              {staleCount} need a status update
            </span>
          )}
        </div>
      </section>

      <section aria-label="Filter transport options" className="space-y-2">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <FilterChip label="All" active={category === "ALL"} onClick={() => setCategory("ALL")} />
          {CATEGORY_ORDER.map((cat) => (
            <FilterChip
              key={cat}
              label={CATEGORY_LABELS[cat]}
              active={category === cat}
              onClick={() => setCategory(cat)}
            />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.12em] text-[#647067]">From</span>
            <select
              value={origin}
              onChange={(event) => {
                setOrigin(event.target.value);
                setDestination("");
              }}
              className="h-11 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-3 text-xs font-semibold text-[#202923]"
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
            <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.12em] text-[#647067]">To</span>
            <select
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
              className="h-11 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-3 text-xs font-semibold text-[#202923]"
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

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-36 rounded-[18px]" />
          <Skeleton className="h-36 rounded-[18px]" />
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-[18px] border border-dashed border-[#D9E3D8] bg-white px-6 py-12 text-center">
          <Bus className="mx-auto h-6 w-6 text-[#647067]" />
          <p className="mt-3 text-sm font-bold text-[#202923]">No transport options match</p>
          <p className="mt-1 text-xs leading-relaxed text-[#647067]">
            Try clearing the filters. Providers add and update services from the operator console.
          </p>
        </div>
      ) : (
        grouped.map((group) => (
          <section key={group.category} aria-labelledby={`cat-${group.category}`}>
            <div className="mb-2 flex items-center justify-between">
              <h2 id={`cat-${group.category}`} className="text-sm font-bold tracking-[-0.02em] text-[#202923]">
                {CATEGORY_LABELS[group.category]}
              </h2>
              <span className="text-[10px] font-semibold text-[#647067]">{group.services.length} option{group.services.length === 1 ? "" : "s"}</span>
            </div>
            <div className="space-y-2.5">
              {group.services.map((service) => (
                <ServiceCard key={service.id} service={service} />
              ))}
            </div>
          </section>
        ))
      )}

      <p className="pb-2 text-center text-[10px] leading-relaxed text-[#647067]">
        Availability and fares come from providers. Fares are shown only when verified.
        Unverified or stale information is labelled - confirm at the station.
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
        "h-8 shrink-0 rounded-full px-3.5 text-[11px] font-bold transition-colors",
        active ? "bg-[#176B52] text-white" : "border border-[#D9E3D8] bg-white text-[#647067]"
      )}
    >
      {label}
    </button>
  );
}

function ServiceCard({ service }: { service: TransportService }) {
  const availability = AVAILABILITY[service.availability];
  const stale = service.freshness === "STALE" || service.freshness === "NO_DATA";
  const Icon = service.category === "CAB" || service.category === "KEKE" ? Car : Bus;

  return (
    <article className="rounded-[18px] border border-[#D9E3D8] bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#EAF2ED] text-[#176B52]">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-sm font-bold text-[#202923]">
              {service.providerName}
              {service.providerIsDemo && (
                <span className="shrink-0 rounded-full bg-[#E9EDE5] px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#647067]">
                  Demo
                </span>
              )}
            </p>
            <p className="truncate text-[10px] text-[#647067]">{service.name}</p>
          </div>
        </div>
        <span className={cn("flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[8px] font-bold uppercase", availability.tone)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", availability.dot)} />
          {availability.label}
        </span>
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-[12px] bg-[#F4F2E9] px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <MapPin className="h-3 w-3 shrink-0 text-[#176B52]" />
          <p className="truncate text-xs font-bold text-[#202923]">{service.originStationName}</p>
        </div>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#647067]" />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
          <p className="truncate text-xs font-bold text-[#202923]">{service.destinationStationName}</p>
          <MapPin className="h-3 w-3 shrink-0 text-[#B8D96B]" />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Meta
          icon={service.fareKobo != null && service.fareVerified ? ShieldCheck : CircleDollarSign}
          label="Fare"
          value={service.fareKobo != null && service.fareVerified ? formatFare(service.fareKobo) : "Not verified"}
          muted={!(service.fareKobo != null && service.fareVerified)}
        />
        <Meta icon={Users} label="Vehicles" value={service.vehiclesAvailable > 0 ? `${service.vehiclesAvailable}` : "None reported"} muted={service.vehiclesAvailable === 0} />
        <Meta icon={Clock3} label="Updated" value={timeAgo(service.statusUpdatedAt)} muted={stale} />
      </div>

      {service.capacity != null && (
        <p className="mt-2 text-[10px] text-[#647067]">Approx. capacity per vehicle: {service.capacity}</p>
      )}

      {stale && (
        <p className="mt-2 flex items-start gap-1.5 rounded-[10px] bg-[#FFF3D9] px-2.5 py-2 text-[10px] font-semibold leading-relaxed text-[#A9650B]">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
          {service.statusUpdatedAt
            ? `Status may be out of date (${freshnessLabel(service.freshness).toLowerCase()}, last updated ${timeAgo(service.statusUpdatedAt)}).`
            : "This provider has not reported availability yet."}
        </p>
      )}

      {service.statusNote && !stale && (
        <p className="mt-2 text-[10px] leading-relaxed text-[#647067]">“{service.statusNote}”</p>
      )}

      <div className="mt-3 flex items-center justify-between border-t border-[#E9EDE5] pt-2.5">
        <Link
          href={`/app/stations?station=${service.originStationId}`}
          className="flex items-center gap-1 text-[11px] font-bold text-[#176B52]"
        >
          Queue at {service.originStationName} <ArrowRight className="h-3 w-3" />
        </Link>
        <span className="text-[9px] font-semibold uppercase tracking-wide text-[#647067]">{CATEGORY_LABELS[service.category]}</span>
      </div>
    </article>
  );
}

function Meta({
  icon: Icon,
  label,
  value,
  muted
}: {
  icon: typeof Users;
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="rounded-[10px] border border-[#E9EDE5] px-2 py-1.5">
      <p className="flex items-center gap-1 text-[8px] font-bold uppercase tracking-[0.1em] text-[#647067]">
        <Icon className="h-2.5 w-2.5" /> {label}
      </p>
      <p className={cn("mt-0.5 truncate text-[11px] font-bold", muted ? "text-[#647067]" : "text-[#202923]")}>{value}</p>
    </div>
  );
}

function formatFare(kobo: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(kobo / 100);
}
