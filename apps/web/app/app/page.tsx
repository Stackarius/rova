"use client";

import {
  ArrowRight,
  Bell,
  Bus,
  CheckCircle2,
  Clock3,
  MapPin,
  Plus,
  QrCode,
  Ticket as TicketIcon,
  Users,
  Wallet as WalletIcon
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { StationDemand, Ticket } from "@/lib/types";
import { formatDateTime, formatNaira, timeAgo } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Skeleton, cn } from "@/components/ui";
import { enablePushNotifications } from "@/features/notifications/push";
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
  }, [], { cacheKey: "home" });

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const firstName = user?.name.split(" ")[0] ?? "there";
  const initials = (user?.name ?? "ROVA")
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
          <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#202923] text-sm font-bold text-white lg:hidden">
            {initials}
          </span>
          <div>
            <h1 className="mt-1 text-[22px] font-bold leading-tight tracking-[-0.03em] text-[#202923] sm:text-[26px]">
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

      <Reveal>
        <JourneyActionCard
          activeTicket={activeTicket}
          cheapest={cheapest === Number.MAX_SAFE_INTEGER ? undefined : cheapest}
          loading={loading}
        />
      </Reveal>

      <Reveal delay={0.08}>
        <WalletBalanceCard />
      </Reveal>

      <section aria-labelledby="live-stations-heading">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="live-stations-heading" className="mt-1 text-lg font-bold tracking-[-0.03em] text-[#202923]">
              Station activity
            </h2>
          </div>
          <Link
            href="/app/stations"
            className="flex items-center gap-1 text-xs font-bold text-[#176B52]"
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

function WalletBalanceCard() {
  const { data } = useAsync(() => api.wallet.get(), [], { cacheKey: "wallet" });
  // The card stays mounted while data loads or if the wallet is unavailable;
  // only the balance value changes. Worst case it shows 0.00.
  const balance = data?.wallet.balanceKobo ?? 0;
  const currency = data?.wallet.currency ?? "NGN";

  return (
    <section className="relative overflow-hidden rounded-[22px] bg-[#176B52] p-5 text-white sm:p-6">
      <div className="absolute -right-10 -top-14 h-40 w-40 rounded-full border-[26px] border-[#B8D96B]/20" />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[#B8D96B]">
            <WalletIcon className="h-3.5 w-3.5" /> Mobility wallet
          </p>
          <p className="mt-2 text-[32px] font-bold leading-none tracking-[-0.04em] tabular-nums">
            {formatNaira(balance)}
          </p>
          <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">
            {currency} · available balance
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/app/wallet/fund"
            className="flex h-11 items-center gap-2 rounded-full bg-[#B8D96B] px-5 text-sm font-bold text-[#202923]"
          >
            <Plus className="h-4 w-4" /> Fund wallet
          </Link>
          <Link
            href="/app/wallet"
            aria-label="Open wallet"
            className="grid h-11 w-11 place-items-center rounded-full border border-white/25 text-white"
          >
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const { data, loading, reload } = useAsync(() => api.notifications.list({ limit: 10 }), [], { cacheKey: "notifications" });

  useEffect(() => {
    const timer = window.setInterval(reload, 20000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const unread = data?.unread ?? 0;
  const items = data?.notifications ?? [];

  async function markRead(id: string) {
    await api.notifications.markRead(id).catch(() => {});
    reload();
  }

  async function markAllRead() {
    await api.notifications.markAllRead().catch(() => {});
    reload();
  }

  async function enablePush() {
    setPushBusy(true);
    setPushMessage("");
    try {
      setPushMessage(await enablePushNotifications());
    } catch (err) {
      setPushMessage(err instanceof Error ? err.message : "Could not enable notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ""}`}
        aria-expanded={open}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#D9E3D8] bg-white text-[#647067] transition-colors hover:border-[#E4EFD0] hover:text-[#176B52]"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#C43D3D] px-1 text-[8px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-[300px] rounded-[16px] border border-[#D9E3D8] bg-white p-3 shadow-[0_16px_40px_rgba(32,41,35,0.12)]">
          <div className="flex items-center justify-between px-1">
            <p className="text-sm font-bold text-[#202923]">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={markAllRead} className="text-[10px] font-bold text-[#176B52]">
                Mark all read
              </button>
            )}
          </div>
          <div className="mt-2 max-h-[280px] space-y-1 overflow-y-auto">
            {loading && !data ? (
              <Skeleton className="h-14 rounded-[12px]" />
            ) : items.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-[#647067]">No notifications yet.</p>
            ) : (
              items.map((n) => {
                const url = typeof n.data.url === "string" ? n.data.url : undefined;
                const priorityDot =
                  n.priority === "CRITICAL" ? "bg-[#C43D3D]" : n.priority === "HIGH" ? "bg-[#A9650B]" : "bg-[#176B52]";
                const inner = (
                  <div className={cn("rounded-[12px] p-2.5", n.readAt ? "bg-white" : "bg-[#EAF2ED]")}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[#202923]">{n.title}</p>
                      {!n.readAt && <span className={cn("mt-1 h-1.5 w-1.5 shrink-0 rounded-full", priorityDot)} />}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#647067]">{n.body}</p>
                    <p className="mt-1 text-[9px] text-[#647067]">{timeAgo(n.createdAt)}</p>
                  </div>
                );
                return url ? (
                  <Link key={n.id} href={url} onClick={() => markRead(n.id)} className="block">
                    {inner}
                  </Link>
                ) : (
                  <button key={n.id} type="button" onClick={() => markRead(n.id)} className="block w-full text-left">
                    {inner}
                  </button>
                );
              })
            )}
          </div>
          <button
            type="button"
            onClick={enablePush}
            disabled={pushBusy}
            className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-[#D9E3D8] text-[11px] font-bold text-[#176B52] disabled:opacity-60"
          >
            <Bell className="h-3.5 w-3.5" /> {pushBusy ? "Enabling…" : "Enable notifications"}
          </button>
          {pushMessage && <p className="mt-1.5 px-1 text-[10px] leading-relaxed text-[#647067]">{pushMessage}</p>}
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
      <div className="min-h-[260px] rounded-[22px] bg-[#202923] p-5 sm:p-6">
        <Skeleton className="h-3 w-28 bg-white/10" />
        <Skeleton className="mt-5 h-14 w-[78%] bg-white/10" />
        <Skeleton className="mt-8 h-14 w-full rounded-full bg-white/10" />
      </div>
    );
  }

  return (
    <div className="relative min-h-[260px] overflow-hidden rounded-[22px] bg-[#202923] p-5 text-white sm:p-6">
      <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full border-[42px] border-white/[0.04]" />
      <svg className="absolute bottom-0 right-0 h-[58%] w-[55%] opacity-20" viewBox="0 0 430 180" fill="none" aria-hidden>
        <path d="M-20 155C70 74 145 180 230 105C302 42 355 60 450 12" stroke="#B8D96B" strokeWidth="3" strokeDasharray="8 12" />
      </svg>

      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/60">
            {activeTicket ? "Continue your journey" : "Next campus journey"}
          </p>
          <span className="flex items-center gap-1.5 rounded-full bg-white/[0.07] px-2.5 py-1 text-[8px] font-bold uppercase tracking-wide text-[#B8D96B]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B8D96B]" /> Live network
          </span>
        </div>

        <h2 className="mt-5 max-w-[470px] text-[30px] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[38px]">
          {activeTicket ? "Your shuttle pass is ready." : "Where are you heading?"}
        </h2>

        <div className="mt-5 flex max-w-[470px] items-center justify-between rounded-[14px] border border-white/10 bg-white/[0.05] px-4 py-3">
          <div>
            <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-white/60">
              {activeTicket ? "Active pass" : "Campus transport"}
            </p>
            <p className="mt-1 flex items-center gap-2 text-sm font-bold">
              Buses, Town-Gboro, cabs <ArrowRight className="h-3.5 w-3.5 text-[#B8D96B]" />
            </p>
          </div>
          {cheapest !== undefined && <p className="text-right text-sm font-bold">from {formatNaira(cheapest)}</p>}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {activeTicket ? (
            <Link
              href={`/app/ticket/${activeTicket.id}`}
              className="flex h-12 w-full items-center justify-between rounded-full bg-white px-5 text-sm font-bold text-[#202923] sm:w-[220px]"
            >
              Show boarding pass
              <QrCode className="h-4 w-4 text-[#176B52]" />
            </Link>
          ) : (
            <Link
              href="/app/buy"
              className="flex h-12 w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white sm:w-[190px]"
            >
              Buy a ticket
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
          <Link
            href="/app/transport"
            className="flex h-12 w-full items-center justify-between rounded-full border border-white/25 px-5 text-sm font-bold text-white sm:w-[230px]"
          >
            Browse transport
            <Bus className="h-4 w-4 text-[#B8D96B]" />
          </Link>
        </div>
      </div>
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
      <div className="rounded-[16px] border border-dashed border-[#D9E3D8] bg-white px-4 py-8 text-center">
        <MapPin className="mx-auto h-5 w-5 text-[#647067]" />
        <p className="mt-2 text-sm font-bold text-[#202923]">No station updates yet</p>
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
            className="group rounded-[16px] border border-[#D9E3D8] bg-white p-4 transition hover:-translate-y-0.5 hover:border-[#E4EFD0] hover:shadow-[0_12px_30px_rgba(23,107,82,0.08)]"
          >
            <div className="flex items-start justify-between gap-2">
              <span className={cn(
                "grid h-9 w-9 place-items-center rounded-[10px]",
                busy ? "bg-[#202923] text-white" : moderate ? "bg-[#176B52] text-white" : "bg-[#EAF2ED] text-[#176B52]"
              )}>
                <Bus className="h-4 w-4" />
              </span>
              <span className="text-[9px] font-bold text-[#647067]">0{index + 1}</span>
            </div>
            <p className="mt-4 truncate text-sm font-bold text-[#202923]">{station.stationName}</p>
            <div className="mt-2 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-[10px] text-[#647067]">
                <Users className="h-3 w-3" /> {station.queueSize} waiting
              </p>
              <span className={cn(
                "h-2 w-2 rounded-full",
                busy ? "bg-[#C43D3D]" : moderate ? "bg-[#A9650B]" : "bg-[#16804A]"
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
    <section className="rounded-[22px] border border-[#D9E3D8] bg-white p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="mt-1 text-lg font-bold tracking-[-0.03em] text-[#202923]">Recent journeys</h2>
        </div>
        <Link href="/app/tickets" className="flex items-center gap-1 text-xs font-bold text-[#647067] hover:text-[#176B52]">
          All tickets <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-14 w-full rounded-[12px]" />
          <Skeleton className="h-14 w-full rounded-[12px]" />
        </div>
      ) : tickets.length === 0 ? (
        <div className="mt-4 rounded-[14px] border border-dashed border-[#D9E3D8] py-8 text-center">
          <TicketIcon className="mx-auto h-5 w-5 text-[#647067]" />
          <p className="mt-2 text-sm font-bold text-[#202923]">No journeys yet</p>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-[#E9EDE5]">
          {tickets.map((ticket) => {
            const status = ticketStatus(ticket.status);
            return (
              <Link
                key={ticket.id}
                href={`/app/ticket/${ticket.id}`}
                className="flex items-center gap-3 py-3 first:pt-1"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#EAF2ED] text-[#176B52]">
                  <TicketIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#202923]">
                    {ticket.ticketType || "Campus shuttle"}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-[#647067]">
                    {formatDateTime(ticket.createdAt)} · {formatNaira(ticket.priceKobo)}
                  </p>
                </div>
                <span className={cn(
                  "text-[8px] font-bold uppercase",
                  ticket.status === "REDEEMED" ? "text-[#176B52]" : "text-[#647067]"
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
      className="group relative flex min-h-[220px] overflow-hidden rounded-[22px] bg-[#176B52] p-5 text-white transition-transform hover:-translate-y-0.5"
    >
      <div className="absolute -right-16 -top-20 h-44 w-44 rounded-full border-[32px] border-white/[0.08]" />
      <div className="relative flex flex-col">
        <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-white text-[#176B52]">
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
