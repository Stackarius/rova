"use client";

import {
  ArrowRight,
  Bell,
  Bus,
  CheckCircle2,
  Clock3,
  MapPin,
  QrCode,
  Ticket as TicketIcon,
  Users
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { StationDemand, Ticket } from "@/lib/types";
import { formatDateTime, formatNaira } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Skeleton, cn } from "@/components/ui";
import { Reveal } from "@/components/motion";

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
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const firstName = user?.name.split(" ")[0] ?? "there";
  const initials = (user?.name ?? "OAU Seat")
    .split(" ")
    .map((name) => name[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const tickets = data?.tickets ?? [];
  const activeTicket = tickets.find((ticket) => ticket.status === "ACTIVE" || ticket.status === "IN_USE");
  const stations = [...(data?.demand ?? [])]
    .sort((a, b) => b.queueSize - a.queueSize)
    .slice(0, 4);
  const cheapest = data?.prices.reduce(
    (minimum, price) => Math.min(minimum, price.amountKobo),
    Number.MAX_SAFE_INTEGER
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#0F172A] text-sm font-bold text-white lg:hidden">
            {initials}
          </span>
          <div>
            <h1 className="mt-1 text-[22px] font-bold leading-tight tracking-[-0.03em] text-[#0F172A] sm:text-[26px]">
              {greeting}, {firstName}
            </h1>
          </div>
        </div>
        <NotificationBell />
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load your dashboard">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      <div className="grid gap-3 lg:grid-cols-[1.32fr_0.68fr]">
        <Reveal>
          <JourneyActionCard
            activeTicket={activeTicket}
            cheapest={cheapest === Number.MAX_SAFE_INTEGER ? undefined : cheapest}
            loading={loading}
          />
        </Reveal>
        <Reveal delay={0.06}>
          <ActiveTicketCard ticket={activeTicket} loading={loading} />
        </Reveal>
      </div>

      <section aria-labelledby="live-stations-heading">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="live-stations-heading" className="mt-1 text-lg font-bold tracking-[-0.03em] text-[#0F172A]">
              Station activity
            </h2>
          </div>
          <Link
            href="/app/stations"
            className="flex items-center gap-1 text-xs font-bold text-[#2563EB]"
          >
            View stations <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <Reveal delay={0.1}>
          <StationStrip stations={stations} loading={loading} />
        </Reveal>
      </section>

      <div className="grid gap-3 lg:grid-cols-[1fr_0.72fr]">
        <Reveal delay={0.14}>
          <RecentJourneys tickets={tickets.slice(0, 4)} loading={loading} />
        </Reveal>
        <Reveal delay={0.18}>
          <CommunityReportCard />
        </Reveal>
      </div>
    </div>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Notifications"
        aria-expanded={open}
        className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[#64748B] transition-colors hover:border-[#BFDBFE] hover:text-[#2563EB]"
      >
        <Bell className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-64 rounded-[16px] border border-[#E2E8F0] bg-white p-4 shadow-[0_16px_40px_rgba(15,23,42,0.12)]">
          <p className="text-sm font-bold text-[#0F172A]">Notifications</p>
          <p className="mt-1 text-xs text-[#64748B]">No new notifications.</p>
        </div>
      )}
    </div>
  );
}

function JourneyActionCard({
  activeTicket,
  cheapest,
  loading
}: {
  activeTicket?: Ticket;
  cheapest?: number;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="min-h-[260px] rounded-[22px] bg-[#0F172A] p-5 sm:p-6">
        <Skeleton className="h-3 w-28 bg-white/10" />
        <Skeleton className="mt-5 h-14 w-[78%] bg-white/10" />
        <Skeleton className="mt-8 h-14 w-full rounded-full bg-white/10" />
      </div>
    );
  }

  return (
    <div className="relative min-h-[260px] overflow-hidden rounded-[22px] bg-[#0F172A] p-5 text-white sm:p-6">
      <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full border-[42px] border-white/[0.04]" />
      <svg className="absolute bottom-0 right-0 h-[58%] w-[55%] opacity-20" viewBox="0 0 430 180" fill="none" aria-hidden>
        <path d="M-20 155C70 74 145 180 230 105C302 42 355 60 450 12" stroke="#60A5FA" strokeWidth="3" strokeDasharray="8 12" />
      </svg>

      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/45">
            {activeTicket ? "Continue your journey" : "Next campus journey"}
          </p>
          <span className="flex items-center gap-1.5 rounded-full bg-white/[0.07] px-2.5 py-1 text-[8px] font-bold uppercase tracking-wide text-[#60A5FA]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#60A5FA]" /> Live network
          </span>
        </div>

        <h2 className="mt-5 max-w-[470px] text-[30px] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[38px]">
          {activeTicket ? "Your shuttle pass is ready." : "Where are you heading?"}
        </h2>

        <div className="mt-5 flex max-w-[470px] items-center justify-between rounded-[14px] border border-white/10 bg-white/[0.05] px-4 py-3">
          <div>
            <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-white/40">
              {activeTicket ? "Active pass" : "Popular route"}
            </p>
            <p className="mt-1 flex items-center gap-2 text-sm font-bold">
              Campus Gate <ArrowRight className="h-3.5 w-3.5 text-[#60A5FA]" /> SUB Hub
            </p>
          </div>
          <p className="text-right text-sm font-bold">
            {cheapest ? formatNaira(cheapest) : "₦150"}
          </p>
        </div>

        <div className="mt-4 flex">
          {activeTicket ? (
            <Link
              href={`/app/ticket/${activeTicket.id}`}
              className="flex h-12 w-full items-center justify-between rounded-full bg-white px-5 text-sm font-bold text-[#0F172A] sm:w-[220px]"
            >
              Show boarding pass
              <QrCode className="h-4 w-4 text-[#2563EB]" />
            </Link>
          ) : (
            <Link
              href="/app/buy"
              className="flex h-12 w-full items-center justify-between rounded-full bg-[#2563EB] px-5 text-sm font-bold text-white sm:w-[190px]"
            >
              Buy a ticket
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function ActiveTicketCard({
  ticket,
  loading
}: {
  ticket?: Ticket;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="min-h-[260px] rounded-[22px] border border-[#E2E8F0] bg-white p-5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-6 h-24 w-full rounded-[16px]" />
      </div>
    );
  }

  return (
    <div className="min-h-[260px] rounded-[22px] border border-[#E2E8F0] bg-white p-5">
      <div className="flex items-center justify-between">
        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#64748B]">Digital pass</p>
        <span className={cn(
          "rounded-full px-2.5 py-1 text-[8px] font-bold uppercase",
          ticket ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#F1F5F9] text-[#64748B]"
        )}>
          {ticket ? "Ready" : "No active pass"}
        </span>
      </div>

      {ticket ? (
        <Link
          href={`/app/ticket/${ticket.id}`}
          className="mt-5 block rounded-[18px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 transition-colors hover:border-[#BFDBFE]"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#64748B]">Campus shuttle</p>
              <p className="mt-1 text-lg font-bold text-[#0F172A]">Gate → SUB</p>
            </div>
            <span className="grid h-12 w-12 place-items-center rounded-[12px] bg-[#2563EB] text-white">
              <QrCode className="h-6 w-6" />
            </span>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-[10px]">
            <span className="text-[#64748B]">{ticket.ticketCode}</span>
            <span className="font-bold text-[#2563EB]">{formatNaira(ticket.priceKobo)}</span>
          </div>
        </Link>
      ) : (
        <div className="mt-5 flex min-h-[150px] flex-col items-center justify-center rounded-[18px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
            <TicketIcon className="h-5 w-5" />
          </span>
          <p className="mt-3 text-sm font-bold text-[#0F172A]">No pass selected</p>
          <p className="mt-1 text-[10px] text-[#64748B]">Purchase a ticket to start a trip</p>
        </div>
      )}
    </div>
  );
}

function StationStrip({
  stations,
  loading
}: {
  stations: StationDemand[];
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-[112px] rounded-[16px]" />
        ))}
      </div>
    );
  }

  if (stations.length === 0) {
    return (
      <div className="rounded-[16px] border border-dashed border-[#CBD5E1] bg-white px-4 py-8 text-center">
        <MapPin className="mx-auto h-5 w-5 text-[#94A3B8]" />
        <p className="mt-2 text-sm font-bold text-[#0F172A]">No station updates yet</p>
      </div>
    );
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {stations.map((station, index) => {
        const busy = station.queueSize >= 25;
        const moderate = station.queueSize >= 10;
        return (
          <Link
            key={station.stationId}
            href="/app/stations"
            className="group rounded-[16px] border border-[#E2E8F0] bg-white p-4 transition hover:-translate-y-0.5 hover:border-[#BFDBFE] hover:shadow-[0_12px_30px_rgba(37,99,235,0.08)]"
          >
            <div className="flex items-start justify-between gap-2">
              <span className={cn(
                "grid h-9 w-9 place-items-center rounded-[10px]",
                busy ? "bg-[#0F172A] text-white" : moderate ? "bg-[#2563EB] text-white" : "bg-[#EFF6FF] text-[#2563EB]"
              )}>
                <Bus className="h-4 w-4" />
              </span>
              <span className="text-[9px] font-bold text-[#94A3B8]">0{index + 1}</span>
            </div>
            <p className="mt-4 truncate text-sm font-bold text-[#0F172A]">{station.stationName}</p>
            <div className="mt-2 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-[10px] text-[#64748B]">
                <Users className="h-3 w-3" /> {station.queueSize} waiting
              </p>
              <span className={cn(
                "h-2 w-2 rounded-full",
                busy ? "bg-[#DC2626]" : moderate ? "bg-[#F59E0B]" : "bg-[#16A34A]"
              )} />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function RecentJourneys({
  tickets,
  loading
}: {
  tickets: Ticket[];
  loading: boolean;
}) {
  return (
    <section className="rounded-[22px] border border-[#E2E8F0] bg-white p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="mt-1 text-lg font-bold tracking-[-0.03em] text-[#0F172A]">Recent journeys</h2>
        </div>
        <Link href="/app/tickets" className="flex items-center gap-1 text-xs font-bold text-[#64748B] hover:text-[#2563EB]">
          All tickets <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-14 w-full rounded-[12px]" />
          <Skeleton className="h-14 w-full rounded-[12px]" />
        </div>
      ) : tickets.length === 0 ? (
        <div className="mt-4 rounded-[14px] border border-dashed border-[#CBD5E1] py-8 text-center">
          <TicketIcon className="mx-auto h-5 w-5 text-[#94A3B8]" />
          <p className="mt-2 text-sm font-bold text-[#0F172A]">No journeys yet</p>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-[#EEF2F7]">
          {tickets.map((ticket) => {
            const status = ticketStatus(ticket.status);
            return (
              <Link
                key={ticket.id}
                href={`/app/ticket/${ticket.id}`}
                className="flex items-center gap-3 py-3 first:pt-1"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#EFF6FF] text-[#2563EB]">
                  <TicketIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#0F172A]">
                    {ticket.ticketType || "Campus shuttle"}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-[#64748B]">
                    {formatDateTime(ticket.createdAt)} · {formatNaira(ticket.priceKobo)}
                  </p>
                </div>
                <span className={cn(
                  "text-[8px] font-bold uppercase",
                  ticket.status === "REDEEMED" ? "text-[#2563EB]" : "text-[#94A3B8]"
                )}>
                  {ticket.status === "REDEEMED" ? "Completed" : status.label}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CommunityReportCard() {
  return (
    <Link
      href="/app/stations"
      className="group relative flex min-h-[220px] overflow-hidden rounded-[22px] bg-[#2563EB] p-5 text-white transition-transform hover:-translate-y-0.5"
    >
      <div className="absolute -right-16 -top-20 h-44 w-44 rounded-full border-[32px] border-white/[0.08]" />
      <div className="relative flex flex-col">
        <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-white text-[#2563EB]">
          <MapPin className="h-5 w-5" />
        </span>
        <div className="mt-auto">
          <h2 className="mt-2 max-w-[250px] text-[22px] font-bold leading-[1.05] tracking-[-0.04em]">
            Help update the next bus
          </h2>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-white/70">
            Report queue activity <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </p>
        </div>
      </div>
    </Link>
  );
}
