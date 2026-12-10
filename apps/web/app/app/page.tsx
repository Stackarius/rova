"use client";

import { ArrowRight, Bus, MapPin, RefreshCw, Ticket as TicketIcon } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { StationDemand, Ticket, TicketPrice } from "@/lib/types";
import { formatNaira, formatWait, timeAgo } from "@/lib/format";
import { freshnessLabel } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Badge, Button, Card, CardBody, EmptyState, Skeleton } from "@/components/ui";

export default function StudentHomePage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(async () => {
    const [tickets, demand, prices] = await Promise.all([
      api.tickets.list(20),
      api.demand.list(),
      api.ticketPrices.list()
    ]);
    return { tickets: tickets.tickets, demand: demand.stations, prices: prices.ticketPrices };
  }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const activeTicket = data?.tickets.find((t) => t.status === "ACTIVE" || t.status === "IN_USE");
  const recent = data?.tickets.slice(0, 3) ?? [];
  const cheapest = data?.prices.reduce(
    (min, p) => (p.amountKobo < min ? p.amountKobo : min),
    Number.MAX_SAFE_INTEGER
  );
  const liveStations = [...(data?.demand ?? [])]
    .filter((s) => s.hasObservation && s.queueSize > 0)
    .sort((a, b) => b.queueSize - a.queueSize)
    .slice(0, 3);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-ink-muted">
          {greeting}, {user?.name.split(" ")[0]}
        </p>
        <h1 className="text-2xl font-bold tracking-tight">Where are you headed?</h1>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn’t refresh">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {/* Primary action */}
      <Link href="/app/buy" className="block">
        <div className="relative overflow-hidden rounded-2xl bg-ink p-5 text-white">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-white/60">Buy ticket</p>
              <p className="mt-1 text-xl font-bold tracking-tight">Digital campus shuttle</p>
              <p className="mt-1 text-sm text-white/70">
                {cheapest && cheapest !== Number.MAX_SAFE_INTEGER
                  ? `From ${formatNaira(cheapest)}`
                  : "Pay with Novac (demo)"}
              </p>
            </div>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10">
              <Bus className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold">
            Continue <ArrowRight className="h-4 w-4" />
          </div>
        </div>
      </Link>

      {/* Active ticket */}
      {loading ? (
        <Skeleton className="h-28 w-full rounded-2xl" />
      ) : activeTicket ? (
        <Card className="overflow-hidden">
          <CardBody className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Your active ticket</p>
              <Badge tone={ticketStatus(activeTicket.status).tone}>
                {activeTicket.status === "IN_USE" ? "In trip" : "Ready to board"}
              </Badge>
            </div>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-lg font-bold tracking-tight">{activeTicket.ticketType || "Campus shuttle"}</p>
                <p className="text-sm text-ink-muted">{formatNaira(activeTicket.priceKobo)} · {activeTicket.ticketCode}</p>
              </div>
              <Link href={`/app/ticket/${activeTicket.id}`}>
                <Button size="sm">Show QR</Button>
              </Link>
            </div>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardBody>
            <EmptyState
              icon={TicketIcon}
              title="No active ticket"
              description="Buy a ticket to get a QR code you can show at boarding."
              action={
                <Link href="/app/buy">
                  <Button size="sm">Buy a ticket</Button>
                </Link>
              }
            />
          </CardBody>
        </Card>
      )}

      {/* Queue snapshot */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Queue conditions</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={reload}
              className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-surface-secondary"
              aria-label="Refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <Link href="/app/stations" className="text-xs font-semibold text-ink underline">
              All stations
            </Link>
          </div>
        </div>
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : liveStations.length === 0 ? (
          <div className="rounded-xl border border-line bg-white p-4 text-sm text-ink-muted">
            Insufficient live data. No recent queue reports.
          </div>
        ) : (
          <div className="space-y-2">
            {liveStations.map((s) => (
              <StationRow key={s.stationId} station={s} />
            ))}
          </div>
        )}
        {data && (
          <p className="mt-2 text-[11px] text-ink-muted">
            Queue data is manually reported and may be outdated. Updated {timeAgo(new Date().toISOString())}.
          </p>
        )}
      </section>

      {/* Recent tickets */}
      {recent.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Recent tickets</h2>
            <Link href="/app/tickets" className="text-xs font-semibold text-ink underline">
              History
            </Link>
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {recent.map((t) => (
              <TicketRow key={t.id} ticket={t} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function StationRow({ station }: { station: StationDemand }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-line bg-white px-3.5 py-3">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-secondary">
          <MapPin className="h-4 w-4 text-ink" />
        </span>
        <div>
          <p className="text-sm font-semibold text-ink">{station.stationName}</p>
          <p className="text-xs text-ink-muted">
            {station.queueSize} in queue · {timeAgo(stationAge(station.ageMinutes))}
          </p>
        </div>
      </div>
      <div className="text-right">
        <Badge tone={station.freshness === "RECENT" ? "success" : station.freshness === "AGING" ? "warn" : "danger"}>
          {freshnessLabel(station.freshness)}
        </Badge>
        <p className="mt-1 text-xs text-ink-muted">
          {station.waitEstimate.available
            ? formatWait(station.waitEstimate.minMinutes, station.waitEstimate.maxMinutes)
            : "No estimate"}
        </p>
      </div>
    </div>
  );
}

function TicketRow({ ticket }: { ticket: Ticket }) {
  const s = ticketStatus(ticket.status);
  return (
    <Link href={`/app/ticket/${ticket.id}`} className="flex items-center justify-between px-3.5 py-3 hover:bg-surface-muted">
      <div>
        <p className="text-sm font-semibold text-ink">{ticket.ticketType || "Campus shuttle"}</p>
        <p className="text-xs text-ink-muted">{ticket.ticketCode} · {timeAgo(ticket.createdAt)}</p>
      </div>
      <Badge tone={s.tone}>{s.label}</Badge>
    </Link>
  );
}

function stationAge(minutes: number): string {
  const d = new Date(Date.now() - minutes * 60000);
  return d.toISOString();
}
