"use client";

import { ArrowLeft, CheckCircle2, Clock, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/types";
import { formatDateTime, formatNaira } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Badge, Button, Card, CardBody, Spinner } from "@/components/ui";

function cacheKey(id: string) {
  return `oau-seat-ticket-${id}`;
}

export default function TicketDetailPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [qr, setQr] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.tickets.get(id);
        setTicket(res.ticket);
        setOffline(false);
        setError("");
        try {
          window.localStorage.setItem(cacheKey(id), JSON.stringify(res.ticket));
        } catch {
          /* storage may be unavailable */
        }
      } catch (err) {
        const cached = typeof window !== "undefined" ? window.localStorage.getItem(cacheKey(id)) : null;
        if (cached) {
          try {
            setTicket(JSON.parse(cached));
            setOffline(true);
          } catch {
            setError("Could not load this ticket.");
          }
        } else {
          setError(err instanceof Error ? err.message : "Could not load this ticket.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Refresh while the ticket is still redeemable so status stays accurate.
  useEffect(() => {
    if (!ticket) return;
    if (ticket.status !== "ACTIVE" && ticket.status !== "IN_USE") return;
    if (offline) return;
    const timer = setInterval(() => load(true), 7000);
    return () => clearInterval(timer);
  }, [ticket, offline, load]);

  useEffect(() => {
    if (!ticket) return;
    QRCode.toDataURL(ticket.qrToken, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 520,
      color: { dark: "#111111", light: "#FFFFFF" }
    })
      .then(setQr)
      .catch(() => setQr(""));
  }, [ticket]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <Spinner />
      </div>
    );
  }

  if (error || !ticket) {
    return (
      <div className="space-y-4">
        <Link href="/app/tickets" className="inline-flex items-center gap-1 text-sm text-ink-muted">
          <ArrowLeft className="h-4 w-4" /> Tickets
        </Link>
        <Alert tone="danger" title="Ticket unavailable">
          {error || "This ticket could not be found."}
        </Alert>
      </div>
    );
  }

  const status = ticketStatus(ticket.status);
  const instructions =
    ticket.status === "ACTIVE"
      ? "Show this QR code to the operator when you board."
      : ticket.status === "IN_USE"
        ? "You have boarded. Show this same QR code again at your drop-off point."
        : ticket.status === "REDEEMED"
          ? "This trip is complete. This ticket can no longer be used."
          : "This ticket is no longer valid.";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/app/tickets" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-secondary">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-bold tracking-tight">Your ticket</h1>
        </div>
        <button
          onClick={() => {
            setRefreshing(true);
            load(true);
          }}
          className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted hover:bg-surface-secondary"
          aria-label="Refresh ticket"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {offline && (
        <Alert tone="warn" title="Showing a saved copy">
          <span className="flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5" /> You appear to be offline. This saved ticket may be out
            of date. QR validation always requires a server connection.
          </span>
        </Alert>
      )}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-ink-muted">Ticket</p>
            <p className="text-sm font-bold tracking-tight">{ticket.ticketType || "Campus shuttle"}</p>
          </div>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>

        <div className="bg-white p-6">
          <div className="mx-auto flex aspect-square w-full max-w-[280px] items-center justify-center rounded-2xl border border-line p-3">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt="Ticket QR code" className="h-full w-full object-contain" />
            ) : (
              <Spinner />
            )}
          </div>
          <p className="mt-4 text-center font-mono text-sm tracking-wider text-ink">{ticket.ticketCode}</p>
          <p className="mt-1 text-center text-xs text-ink-muted">{instructions}</p>
        </div>

        <div className="border-t border-line px-4 py-3">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Paid" value={formatNaira(ticket.priceKobo)} />
            <Info label="Issued" value={formatDateTime(ticket.issuedAt)} />
            <Info label="Valid until" value={formatDateTime(ticket.expiresAt)} />
            <Info label="Status" value={status.label} />
            <Info label="Redeemed" value={ticket.redeemedAt ? formatDateTime(ticket.redeemedAt) : "—"} />
          </div>
        </div>
      </Card>

      {ticket.status === "ACTIVE" && (
        <div className="space-y-2 rounded-xl border border-line bg-surface-muted p-3.5 text-sm text-ink-muted">
          <p className="flex items-center gap-2 font-medium text-ink">
            <Clock className="h-4 w-4" /> Before boarding
          </p>
          <ul className="ml-6 list-disc space-y-1">
            <li>Join the queue for your route. A ticket does not reserve a seat.</li>
            <li>Buses depart when full.</li>
            <li>Show this QR to the operator; they scan it to confirm boarding.</li>
          </ul>
        </div>
      )}

      {ticket.status === "REDEEMED" && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-success">
          <CheckCircle2 className="h-4 w-4" /> Trip completed
        </div>
      )}

      <p className="flex items-center justify-center gap-1 text-[11px] text-ink-muted">
        <ShieldCheck className="h-3 w-3" /> Each ticket can be boarded once and completed once.
      </p>

      {ticket.status === "REDEEMED" && (
        <Link href="/app/buy">
          <Button fullWidth size="lg">Buy another ticket</Button>
        </Link>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-0.5 break-words font-medium text-ink">{value}</p>
    </div>
  );
}
