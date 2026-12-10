"use client";

import { ArrowRight, Bell, ChevronDown, MapPin, QrCode, Ticket as TicketIcon } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { StationDemand, Ticket, Vehicle } from "@/lib/types";
import { formatDateTime, formatNaira, timeAgo } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Button, Skeleton } from "@/components/ui";
import { Reveal } from "@/components/motion";

const DEMO_WALLET_KOBO = 150000;

const TransportScene = dynamic(
  () => import("@/components/transport/TransportScene").then((module) => module.TransportScene),
  { ssr: false }
);

export default function StudentHomePage() {
  const { user } = useAuth();

  const { data, loading, error, reload } = useAsync(async () => {
    const [tickets, demand, prices] = await Promise.all([
      api.tickets.list(20),
      api.demand.list(),
      api.ticketPrices.list()
    ]);
    return {
      tickets: tickets.tickets,
      demand: demand.stations,
      prices: prices.ticketPrices
    };
  }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const firstName = user?.name.split(" ")[0] ?? "there";
  const initials = (user?.name ?? "OAU Seat")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const tickets = data?.tickets ?? [];
  const activeTicket = tickets.find((t) => t.status === "ACTIVE" || t.status === "IN_USE");
  const liveStations = [...(data?.demand ?? [])]
    .filter((s) => s.hasObservation)
    .sort((a, b) => b.queueSize - a.queueSize)
    .slice(0, 4);
  const simulationVehicles = useMemo<Vehicle[]>(() => {
    return (data?.demand ?? []).flatMap((station, stationIndex) =>
      Array.from({ length: Math.min(station.availableBuses, 2) }).map((_, busIndex) => ({
        id: `demo-${station.stationId}-${busIndex}`,
        registrationNumber: `OAU-${String(stationIndex * 2 + busIndex + 1).padStart(2, "0")}`,
        capacity: station.avgCapacity || 30,
        homeStationId: station.stationId,
        homeStationName: station.stationName,
        currentStationId: station.stationId,
        currentStationName: station.stationName,
        status: busIndex === 0 && station.queueSize >= 25 ? "BOARDING" : "AT_HOME_STATION",
        createdAt: new Date().toISOString()
      }))
    );
  }, [data?.demand]);
  const recentTickets = tickets.slice(0, 3);
  const cheapest = data?.prices.reduce(
    (min, p) => Math.min(min, p.amountKobo),
    Number.MAX_SAFE_INTEGER
  );
  const lastPayment = tickets[0]?.priceKobo;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-ink text-sm font-bold text-white lg:hidden">
            {initials}
          </span>
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-muted lg:hidden">
              OAU Seat • Demo data
            </p>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              {greeting}, {firstName}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <NotificationBell />
        </div>
      </div>
      {error && (
        <Alert tone="danger" title="Couldn’t load your dashboard">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Reveal className="order-1">
          <BookingCard
            cheapest={cheapest === Number.MAX_SAFE_INTEGER ? undefined : cheapest}
            loading={loading}
          />
        </Reveal>

        <Reveal delay={0.06} className="order-2">
          <ActiveTicketCard ticket={activeTicket} loading={loading} empty={false} />
        </Reveal>

        <Reveal delay={0.12} className="order-3 lg:order-5">
          <div id="wallet" className="scroll-mt-24">
            <WalletCard lastPayment={lastPayment} loading={loading} />
          </div>
        </Reveal>

        <Reveal delay={0.18} className="order-4 lg:order-3 lg:col-span-2">
          <StationOverview
            stations={liveStations.length > 0 ? liveStations : (data?.demand ?? [])}
            vehicles={simulationVehicles}
            loading={loading}
            empty={false}
          />
        </Reveal>

        <Reveal delay={0.24} className="order-5 lg:order-4">
          <RecentJourneys tickets={recentTickets} loading={loading} empty={false} />
        </Reveal>
      </div>
    </div>
  );
}

/* ------------------------------ Header bits ------------------------------ */

function NotificationBell() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Notifications"
        aria-expanded={open}
        className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-white text-ink-muted transition-colors hover:text-ink"
      >
        <Bell className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-20 w-56 rounded-xl border border-line bg-white p-4 shadow-card">
          <p className="text-sm font-semibold">Notifications</p>
          <p className="mt-1 text-xs text-ink-muted">No new notifications.</p>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Booking card ----------------------------- */

function BookingCard({ cheapest, loading }: { cheapest?: number; loading: boolean }) {
  return (
    <div className="flex h-full flex-col rounded-2xl bg-white p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
          Campus shuttle booking
        </p>
        <span className="rounded bg-surface-secondary px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-ink-muted">
          Demo data
        </span>
      </div>

      <h2 className="mt-3 max-w-md text-3xl font-bold leading-[1.05] tracking-tight sm:text-4xl">
        Where are you heading on campus?
      </h2>
      <p className="mt-2 text-sm text-ink-muted">Book a QR pass in seconds.</p>

      <div className="mt-5 rounded-xl bg-surface-muted p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
              Suggested route
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold leading-snug">
              Campus Gate <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" /> Academic Area
            </p>
          </div>
          <div className="text-right">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
              Standard fare
            </p>
          {loading ? (
            <Skeleton className="mt-2 h-4 w-28" />
          ) : (
            <p className="mt-1.5 whitespace-nowrap text-sm font-semibold">
              {cheapest ? `${formatNaira(cheapest)} • Instant QR` : "Instant QR"}
            </p>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------- Active ticket card -------------------------- */

function ActiveTicketCard({
  ticket,
  loading,
  empty
}: {
  ticket?: Ticket;
  loading: boolean;
  empty: boolean;
}) {
  if (loading) {
    return (
      <div className="flex h-full min-h-[280px] flex-col rounded-2xl bg-ink p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-3 w-32 bg-white/10" />
          <Skeleton className="h-6 w-24 bg-white/10" />
        </div>
        <div className="mt-10 space-y-3">
          <Skeleton className="h-7 w-44 bg-white/10" />
          <Skeleton className="h-3 w-36 bg-white/10" />
          <Skeleton className="h-3 w-48 bg-white/10" />
        </div>
        <Skeleton className="mt-auto h-11 w-full rounded-full bg-white/10" />
      </div>
    );
  }

  const shown = empty ? undefined : ticket;

  return (
    <div className="flex h-full flex-col rounded-2xl bg-ink p-5 text-white sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
          Active ticket status
        </p>
        <span
          className={
            "rounded px-2 py-1 text-[9px] font-bold uppercase tracking-wide " +
            (shown ? "bg-primary text-white" : "bg-white/10 text-white/50")
          }
        >
          {shown ? (shown.status === "IN_USE" ? "In trip" : "Boarding ready") : "No active pass"}
        </span>
      </div>

      {shown ? (
        <>
          <div className="mt-8 flex items-start justify-between gap-4 sm:mt-10">
            <div className="min-w-0">
              <p className="truncate text-xl font-bold tracking-tight sm:text-2xl">
                {shown.ticketType || "Campus shuttle"}
              </p>
              <p className="mt-1 text-sm text-white/50">
                PASS {shown.ticketCode} • {formatNaira(shown.priceKobo)}
              </p>
              <p className="mt-1 text-xs text-white/40">
                Two-scan validation: {shown.status === "IN_USE" ? 1 : 0} of 2 scans used
              </p>
            </div>
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white text-ink">
              <QrCode className="h-7 w-7" />
            </span>
          </div>
          <div className="mt-auto pt-8">
            <Link href={`/app/ticket/${shown.id}`}>
              <Button variant="inverse" pill fullWidth>
                Show boarding pass
              </Button>
            </Link>
          </div>
        </>
      ) : (
        <div className="mt-8 flex flex-1 flex-col justify-between gap-6">
          <div>
            <p className="text-xl font-bold tracking-tight">No active ticket</p>
            <p className="mt-1 text-sm text-white/45">
              Buy a ticket to get a QR pass for boarding.
            </p>
          </div>
          <Link href="/app/buy">
            <Button variant="inverse" pill fullWidth>
              Buy a ticket
            </Button>
          </Link>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- Wallet card ----------------------------- */

function WalletCard({ lastPayment, loading }: { lastPayment?: number; loading: boolean }) {
  return (
    <div className="rounded-2xl bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
            <span className="lg:hidden">Campus wallet</span>
            <span className="hidden lg:inline">Payment information</span>
          </p>
          {loading ? (
            <Skeleton className="mt-2 h-8 w-32" />
          ) : (
            <p className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              {formatNaira(DEMO_WALLET_KOBO)}
            </p>
          )}
          <p className="mt-1 text-xs text-ink-muted lg:text-sm">
            OAU Campus Wallet • Demo balance
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
          <Link href="/app/buy">
            <Button size="sm" pill>
              Get ticket
            </Button>
          </Link>
          <Link href="/app/buy">
            <Button size="sm" variant="secondary" pill>
              Manage wallet
            </Button>
          </Link>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-between border-t border-line pt-4 text-xs sm:text-sm">
        <span className="text-ink-muted">
          Last payment: {lastPayment != null ? formatNaira(lastPayment) : "None yet"}
        </span>
        <Link href="/app/buy" className="font-semibold underline">
          Top up wallet
        </Link>
      </div>
    </div>
  );
}

/* ---------------------------- Station overview --------------------------- */

function StationOverview({
  stations,
  vehicles,
  loading,
  empty
}: {
  stations: StationDemand[];
  vehicles: Vehicle[];
  loading: boolean;
  empty: boolean;
}) {
  const shown = empty ? [] : stations;
  const [selectedStationId, setSelectedStationId] = useState<string>();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const selectedStation =
    shown.find((station) => station.stationId === selectedStationId) ?? shown[0];

  return (
    <div className="rounded-2xl bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Station Overview</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Reported conditions across campus stations (Demo).
          </p>
        </div>
        <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
          Updated via scan reports
        </span>
      </div>

      {loading ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[104px] rounded-xl" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface-muted px-4 py-8 text-center">
          <MapPin className="h-5 w-5 text-ink-muted" />
          <p className="mt-2 text-sm font-semibold">No queue reports yet</p>
          <p className="text-xs text-ink-muted">
            Conditions appear when riders or staff report them.
          </p>
        </div>
      ) : (
        <>
          <div className="relative mt-5">
            <button
              type="button"
              onClick={() => setDropdownOpen((open) => !open)}
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              className="flex h-12 w-full items-center justify-between rounded-xl border border-line bg-white px-4 text-left text-sm font-semibold"
            >
              <span>{selectedStation?.stationName ?? "Select a station"}</span>
              <ChevronDown
                className={`h-4 w-4 text-ink-muted transition-transform ${
                  dropdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            {dropdownOpen && (
              <div
                role="listbox"
                className="absolute left-0 right-0 top-[52px] z-30 overflow-hidden rounded-xl border border-line bg-white p-1 shadow-card"
              >
                {shown.map((station) => (
                  <button
                    key={station.stationId}
                    type="button"
                    role="option"
                    aria-selected={selectedStation?.stationId === station.stationId}
                    onClick={() => {
                      setSelectedStationId(station.stationId);
                      setDropdownOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm ${
                      selectedStation?.stationId === station.stationId
                        ? "bg-surface-secondary font-semibold"
                        : "hover:bg-surface-muted"
                    }`}
                  >
                    <span>{station.stationName}</span>
                    <span className="text-xs text-ink-muted">
                      {station.queueSize} queue
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mt-5">
            <TransportScene
              stations={shown}
              vehicles={vehicles}
              deployments={[]}
              selectedStationId={selectedStation?.stationId}
              onSelectStation={(station) => setSelectedStationId(station.stationId)}
            />
          </div>
          {selectedStation && (
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <StationDetail label="Station" value={selectedStation.stationName} />
              <StationDetail label="Queue" value={`${selectedStation.queueSize} riders`} />
              <StationDetail
                label="Wait"
                value={
                  selectedStation.waitEstimate.available
                    ? `~${selectedStation.waitEstimate.pointMinutes} min`
                    : "Insufficient data"
                }
              />
              <StationDetail
                label="Buses"
                value={`${selectedStation.availableBuses} available`}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StationDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-muted px-3 py-3">
      <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-ink-muted">{label}</p>
      <p className="mt-1 truncate text-xs font-semibold">{value}</p>
    </div>
  );
}

/* ----------------------------- Recent journeys --------------------------- */

function RecentJourneys({
  tickets,
  loading,
  empty
}: {
  tickets: Ticket[];
  loading: boolean;
  empty: boolean;
}) {
  const shown = empty ? [] : tickets;

  return (
    <div className="rounded-2xl bg-white p-5 sm:p-6">
      <h2 className="text-lg font-bold tracking-tight">Recent Journeys</h2>

      {loading ? (
        <div className="mt-4 space-y-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface-muted px-4 py-8 text-center">
          <TicketIcon className="h-5 w-5 text-ink-muted" />
          <p className="mt-2 text-sm font-semibold">No journeys yet</p>
          <p className="text-xs text-ink-muted">Your purchased tickets will appear here.</p>
        </div>
      ) : (
        <div className="mt-2 divide-y divide-line">
          {shown.map((ticket) => {
            const status = ticketStatus(ticket.status);
            return (
              <Link
                key={ticket.id}
                href={`/app/ticket/${ticket.id}`}
                className="flex items-center justify-between gap-3 py-4 first:pt-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {ticket.ticketType || "Campus shuttle"}
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    {formatDateTime(ticket.createdAt)} • {formatNaira(ticket.priceKobo)}
                  </p>
                </div>
                <span
                  className={
                    "shrink-0 text-[10px] font-bold uppercase tracking-wide " +
                    (ticket.status === "REDEEMED" ? "text-primary" : "text-ink-muted")
                  }
                >
                  {ticket.status === "REDEEMED" ? "Completed" : status.label}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
