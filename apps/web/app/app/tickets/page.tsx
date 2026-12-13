"use client";

import { ArrowRight, CalendarClock, QrCode, Ticket as TicketIcon, TicketPlus, X } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/types";
import { formatDateTime, formatNaira } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Skeleton, cn } from "@/components/ui";

export default function TicketsPage() {
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.tickets.list(100);
    return res.tickets;
  }, [], { cacheKey: "tickets" });
  const active = data?.filter((ticket) => ticket.status === "ACTIVE" || ticket.status === "IN_USE") ?? [];
  const history = data?.filter((ticket) => ticket.status !== "ACTIVE" && ticket.status !== "IN_USE") ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.04em] text-[#202923] lg:text-[32px]">My tickets</h1>
        </div>
        <Link href="/app/buy" className="flex h-10 items-center gap-2 rounded-full bg-[#176B52] px-4 text-sm font-bold text-white">
          <TicketPlus className="h-4 w-4" /> Buy
        </Link>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load tickets">
          {error.message} <button onClick={reload} className="font-semibold underline">Retry</button>
        </Alert>
      )}

      {loading ? (
        <Skeleton className="h-56 rounded-[22px]" />
      ) : (
        <>
          {active.length > 0 ? (
            <section>
              <h2 className="mb-3 text-sm font-semibold text-[#647067]">Ready to use</h2>
              <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                {active.map((ticket) => (
                  <TicketCard
                    key={ticket.id}
                    ticket={ticket}
                    onShowDetails={() => setSelectedTicket(ticket)}
                  />
                ))}
              </div>
            </section>
          ) : (
            <Link href="/app/buy" className="relative flex min-h-[180px] overflow-hidden rounded-[22px] bg-[#202923] p-5 text-white">
              <div className="relative flex flex-1 flex-col">
                <h2 className="max-w-[260px] text-[26px] font-bold leading-[1.02] tracking-[-0.04em]">Buy your next campus ticket</h2>
                <span className="mt-auto flex items-center gap-2 text-sm font-bold text-[#B8D96B]">Get a QR pass <ArrowRight className="h-4 w-4" /></span>
              </div>
              <span className="grid h-16 w-16 place-items-center self-center rounded-[18px] border border-white/10 bg-white/[0.06]">
                <QrCode className="h-8 w-8" />
              </span>
            </Link>
          )}

          <section>
            <div className="mb-3 flex items-end justify-between">
              <h2 className="text-lg font-bold tracking-[-0.03em] text-[#202923]">Recent tickets</h2>
              <span className="text-xs text-[#647067]">Last 5</span>
            </div>

            {history.length === 0 ? (
              <div className="rounded-[16px] border border-dashed border-[#D9E3D8] bg-white py-10 text-center">
                <TicketIcon className="mx-auto h-5 w-5 text-[#647067]" />
                <p className="mt-2 text-sm font-bold text-[#202923]">No ticket history yet</p>
              </div>
            ) : (
              <div className="grid gap-2 lg:grid-cols-2">
                {history.slice(0, 5).map((ticket) => {
                  const status = ticketStatus(ticket.status);
                  return (
                    <Link key={ticket.id} href={`/app/ticket/${ticket.id}`} className="flex items-center gap-3 rounded-[16px] border border-[#D9E3D8] bg-white px-4 py-3 hover:border-[#E4EFD0] hover:bg-[#F4F2E9]">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[11px] bg-[#EAF2ED] text-[#176B52]"><TicketIcon className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[#202923]">{ticket.ticketType || "Campus shuttle"}</p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-[#647067]"><CalendarClock className="h-3 w-3" /> {formatDateTime(ticket.issuedAt)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-[#202923]">{formatNaira(ticket.priceKobo)}</p>
                        <p className={cn("mt-1 text-[10px] font-bold uppercase", ticket.status === "REDEEMED" ? "text-[#176B52]" : "text-[#647067]")}>
                          {ticket.status === "REDEEMED" ? "Completed" : status.label}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
      {selectedTicket && (
        <TicketBottomSheet
          ticket={selectedTicket}
          onClose={() => setSelectedTicket(null)}
        />
      )}
    </div>
  );
}

function TicketCard({ ticket, onShowDetails }: { ticket: Ticket; onShowDetails: () => void }) {
  const status = ticketStatus(ticket.status);
  return (
    <article className="overflow-hidden rounded-[22px] border border-[#D9E3D8] bg-white">
      <div className="flex items-center justify-between border-b border-[#D9E3D8] px-5 py-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#647067]">ROVA pass</p>
        <span className="rounded-full bg-[#E8F5EC] px-2.5 py-1 text-[10px] font-bold uppercase text-[#16804A]">{status.label}</span>
      </div>
      <div className="grid grid-cols-[1fr_88px] gap-4 p-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#647067]">Campus shuttle</p>
          <p className="mt-2 text-xl font-bold text-[#202923]">Gate → SUB</p>
          <p className="mt-4 font-mono text-[10px] text-[#647067]">{ticket.ticketCode}</p>
          <p className="mt-3 text-sm font-bold text-[#176B52]">{formatNaira(ticket.priceKobo)}</p>
        </div>
        <span className="grid aspect-square place-items-center rounded-[16px] bg-[#202923] text-white"><QrCode className="h-10 w-10" /></span>
      </div>
      <button
        type="button"
        onClick={onShowDetails}
        className="flex h-11 w-full items-center justify-between border-t border-[#D9E3D8] px-5 text-sm font-bold text-[#176B52]"
      >
        Show details <ArrowRight className="h-4 w-4" />
      </button>
    </article>
  );
}

function TicketBottomSheet({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const status = ticketStatus(ticket.status);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Active ticket details"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-t-[28px] bg-white px-5 pb-[calc(var(--safe-bottom)+20px)] pt-3 shadow-[0_-24px_80px_rgba(32,41,35,0.22)] sm:rounded-[28px] sm:pb-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#D9E3D8]" />
        <div className="mt-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-[-0.03em] text-[#202923]">Campus shuttle pass</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket details"
            className="grid h-9 w-9 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-[18px] bg-[#202923] p-4 text-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/70">Route</p>
              <p className="mt-1 text-lg font-bold">Campus Gate → SUB Hub</p>
            </div>
            <span className="rounded-full bg-[#E8F5EC] px-2.5 py-1 text-[10px] font-bold uppercase text-[#16804A]">{status.label}</span>
          </div>
          <div className="mt-4 grid grid-cols-3 border-t border-white/10 pt-3">
            <div>
              <p className="text-[10px] text-white/65">Fare</p>
              <p className="mt-1 text-xs font-bold">{formatNaira(ticket.priceKobo)}</p>
            </div>
            <div className="border-x border-white/10 pl-3">
              <p className="text-[10px] text-white/65">Issued</p>
              <p className="mt-1 text-xs font-bold">{formatDateTime(ticket.issuedAt).replace(/,.*/, "")}</p>
            </div>
            <div className="pl-3">
              <p className="text-[10px] text-white/65">Pass</p>
              <p className="mt-1 truncate text-xs font-bold">{ticket.ticketCode}</p>
            </div>
          </div>
        </div>

        <Link
          href={`/app/ticket/${ticket.id}`}
          className="mt-4 flex h-12 items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white"
        >
          Open boarding pass <QrCode className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
