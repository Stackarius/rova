"use client";

import { ArrowLeft, CheckCircle2, Clock, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/types";
import { formatDateTime, formatNaira } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Spinner, cn } from "@/components/ui";

function cacheKey(id: string) { return `oau-seat-ticket-${id}`; }

export default function TicketDetailPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [qr, setQr] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.tickets.get(id);
      setTicket(res.ticket);
      setOffline(false);
      setError("");
      try { window.localStorage.setItem(cacheKey(id), JSON.stringify(res.ticket)); } catch {}
    } catch (err) {
      const cached = window.localStorage.getItem(cacheKey(id));
      if (cached) {
        try { setTicket(JSON.parse(cached)); setOffline(true); } catch { setError("Could not load this ticket."); }
      } else setError(err instanceof Error ? err.message : "Could not load this ticket.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!ticket || offline || (ticket.status !== "ACTIVE" && ticket.status !== "IN_USE")) return;
    const timer = setInterval(() => load(true), 7000);
    return () => clearInterval(timer);
  }, [ticket, offline, load]);
  useEffect(() => {
    if (!ticket) return;
    QRCode.toDataURL(ticket.qrToken, { errorCorrectionLevel: "M", margin: 1, width: 520, color: { dark: "#0F172A", light: "#FFFFFF" } }).then(setQr).catch(() => setQr(""));
  }, [ticket]);

  if (loading) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (error || !ticket) {
    return (
      <div className="space-y-4">
        <Link href="/app/tickets" className="flex items-center gap-2 text-sm font-bold text-[#64748B]"><ArrowLeft className="h-4 w-4" /> Tickets</Link>
        <Alert tone="danger" title="Ticket unavailable">{error || "This ticket could not be found."}</Alert>
      </div>
    );
  }

  const status = ticketStatus(ticket.status);
  const instruction = ticket.status === "ACTIVE"
    ? "Scan when boarding"
    : ticket.status === "IN_USE"
      ? "Scan again at drop-off"
      : "Ticket no longer valid";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/app/tickets" className="grid h-10 w-10 place-items-center rounded-full border border-[#E2E8F0] bg-white"><ArrowLeft className="h-4 w-4" /></Link>
          <div>
            <h1 className="mt-1 text-[22px] font-bold tracking-[-0.04em] text-[#0F172A]">Your ticket</h1>
          </div>
        </div>
        <button
          onClick={() => { setRefreshing(true); load(true); }}
          aria-label="Refresh ticket"
          className="grid h-10 w-10 place-items-center rounded-full border border-[#E2E8F0] bg-white text-[#64748B]"
        >
          <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
        </button>
      </div>

      {offline && (
        <Alert tone="warn" title="Showing a saved copy">
          <span className="flex items-center gap-1.5"><WifiOff className="h-3.5 w-3.5" /> This saved ticket may be out of date.</span>
        </Alert>
      )}

      <article className="overflow-hidden rounded-[24px] border border-[#E2E8F0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#64748B]">OAU Seat · Campus shuttle</p>
            <p className="mt-1 text-sm font-bold text-[#0F172A]">{ticket.ticketType || "Standard trip"}</p>
          </div>
          <span className={cn("rounded-full px-2.5 py-1 text-[10px] font-bold uppercase", ticket.status === "ACTIVE" || ticket.status === "IN_USE" ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#F1F5F9] text-[#64748B]")}>
            {status.label}
          </span>
        </div>

        <div className="p-5">
          <div className="rounded-[18px] bg-[#2563EB] p-5 text-white">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/65">Active corridor</p>
            <p className="mt-2 text-xl font-bold">Campus Gate <span className="text-[#BFDBFE]">→</span> SUB Hub</p>
          </div>
          <div className="mx-auto mt-5 grid aspect-square w-full max-w-[280px] place-items-center rounded-[18px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            {qr ? <img src={qr} alt="Ticket QR code" className="h-full w-full object-contain" /> : <Spinner />}
          </div>
          <p className="mt-3 text-center font-mono text-xs font-bold text-[#0F172A]">{ticket.ticketCode}</p>
          <p className="mt-1 text-center text-xs text-[#64748B]">{instruction}</p>
        </div>

        <div className="grid grid-cols-2 border-t border-[#E2E8F0]">
          <Info label="Paid" value={formatNaira(ticket.priceKobo)} />
          <Info label="Issued" value={formatDateTime(ticket.issuedAt)} />
          <Info label="Valid until" value={formatDateTime(ticket.expiresAt)} />
          <Info label="Status" value={status.label} />
        </div>
      </article>

      {ticket.status === "ACTIVE" && (
        <div className="rounded-[16px] border border-[#E2E8F0] bg-white p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><Clock className="h-4 w-4 text-[#2563EB]" /> Before boarding</p>
          <p className="mt-2 text-xs leading-relaxed text-[#64748B]">Join the queue for your route. The ticket does not reserve a seat; buses depart when full.</p>
        </div>
      )}

      {ticket.status === "REDEEMED" && (
        <Link href="/app/buy" className="flex h-12 items-center justify-center rounded-full bg-[#2563EB] text-sm font-bold text-white">Buy another ticket</Link>
      )}

      <p className="flex items-center justify-center gap-1 text-[10px] text-[#64748B]"><ShieldCheck className="h-3 w-3" /> One boarding scan and one drop-off scan.</p>
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-r border-[#EEF2F7] px-4 py-3 last:border-r-0">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">{label}</p>
      <p className="mt-1 break-words text-[11px] font-bold text-[#0F172A]">{value}</p>
    </div>
  );
}
