"use client";

import { ArrowLeft, ArrowRight, Check, CreditCard, ShieldCheck, Ticket as TicketIcon, Wallet as WalletIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { TicketPrice } from "@/lib/types";
import { formatNaira } from "@/lib/format";
import { Alert, Skeleton, cn } from "@/components/ui";
import { PasscodeSheet } from "@/features/auth/passcode-sheet";

type PaymentMethod = "wallet" | "checkout";

export default function BuyPage() {
  const router = useRouter();
  const { data, loading, error } = useAsync(async () => (await api.ticketPrices.list()).ticketPrices, [], { cacheKey: "ticket-prices" });
  const walletInfo = useAsync(() => api.wallet.get(), [], { cacheKey: "wallet" });
  const ticketsInfo = useAsync(() => api.tickets.list(50), [], { cacheKey: "tickets" });
  const [selected, setSelected] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("wallet");
  const [submitting, setSubmitting] = useState(false);
  const [passcodeFor, setPasscodeFor] = useState<null | PaymentMethod>(null);
  // One idempotency key per price so a retried purchase cannot debit twice.
  const idempotencyKeys = useRef<Record<string, string>>({});

  const selectedPrice = data?.find((price) => price.id === selected);
  const balance = walletInfo.data?.wallet.balanceKobo ?? 0;
  const walletReady = Boolean(walletInfo.data);
  const canPayWithWallet = selectedPrice ? balance >= selectedPrice.amountKobo : false;
  const unusedTickets = (ticketsInfo.data?.tickets ?? []).filter((t) => t.status === "ACTIVE").length;

  async function startCheckout(passcode: string) {
    if (!selected) return;
    setSubmitting(true);
    try {
      const res = await api.payments.initialize(selected, passcode);
      if (res.checkout.isMock) router.push(`/app/checkout/${res.payment.reference}`);
      else if (res.checkoutUrl) window.location.href = res.checkoutUrl;
      else router.push(`/app/checkout/${res.payment.reference}`);
    } catch (err) {
      throw err instanceof ApiError ? err : new Error("Could not start payment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function payWithWallet(passcode: string) {
    if (!selectedPrice) return;
    setSubmitting(true);
    try {
      // crypto.randomUUID needs a secure context (HTTPS/localhost); the app is
      // also used over plain http on a LAN, so fall back to getRandomValues.
      const key =
        idempotencyKeys.current[selectedPrice.id] ??
        (idempotencyKeys.current[selectedPrice.id] = newIdempotencyKey());
      const res = await api.wallet.purchaseTicket(selectedPrice.id, key, passcode);
      delete idempotencyKeys.current[selectedPrice.id];
      if (res.ticket) router.push(`/app/ticket/${res.ticket.id}`);
      else router.push("/app/tickets");
    } catch (err) {
      throw err instanceof ApiError ? err : new Error("Could not complete the wallet purchase.");
    } finally {
      setSubmitting(false);
    }
  }

  const primaryAction =
    method === "wallet"
      ? {
          label: canPayWithWallet ? "Pay with wallet" : "Fund wallet to pay",
          onClick: () => (canPayWithWallet ? setPasscodeFor("wallet") : router.push("/app/wallet/fund")),
          icon: WalletIcon
        }
      : { label: "Continue to payment", onClick: () => setPasscodeFor("checkout"), icon: CreditCard };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app" className="grid h-10 w-10 place-items-center rounded-full border border-[#D9E3D8] bg-white text-[#647067]">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Buy a ticket</h1>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-[22px] bg-[#202923] p-5 text-white">
        <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full border-[28px] border-white/[0.05]" />
        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#B8D96B]">Campus transport</p>
        <p className="mt-3 flex items-center gap-2 text-xl font-bold">
          Buses, Town-Gboro, cabs <ArrowRight className="h-4 w-4 text-[#B8D96B]" />
        </p>
        <p className="mt-2 text-xs text-white/60">
          Choose a ticket below to continue to secure checkout, or{" "}
          <Link href="/app/transport" className="font-semibold text-[#B8D96B] underline">
            browse providers and routes
          </Link>
          .
        </p>
      </div>

      {unusedTickets > 0 && (
        <div className="flex items-start gap-3 rounded-[18px] border border-[#D9E3D8] bg-[#EAF2ED] p-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#176B52] text-[#B8D96B]">
            <TicketIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#202923]">
              You already have {unusedTickets} unused ticket{unusedTickets === 1 ? "" : "s"}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#647067]">
              Tickets don&apos;t expire until they are used - use what you have first.
            </p>
            <Link href="/app/tickets" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#176B52]">
              View my tickets <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {loading && <div className="grid gap-3"><Skeleton className="h-28 rounded-[18px]" /><Skeleton className="h-28 rounded-[18px]" /></div>}
      {error && <Alert tone="danger" title="Couldn't load ticket prices">{error.message}</Alert>}
      {!loading && data?.length === 0 && (
        <div className="rounded-[18px] border border-dashed border-[#D9E3D8] bg-white py-10 text-center">
          <p className="text-sm font-bold text-[#202923]">No tickets available</p>
        </div>
      )}

      <div className="grid gap-3">
        {data?.map((price) => (
          <PriceCard key={price.id} price={price} selected={selected === price.id} onSelect={() => setSelected(price.id)} />
        ))}
      </div>

      {data && data.length > 0 && (
        <div className="rounded-[18px] border border-[#D9E3D8] bg-white p-4">
          <p className="text-xs font-bold text-[#202923]">Payment method</p>
          <div className="mt-3 grid gap-2">
            <button
              type="button"
              onClick={() => setMethod("wallet")}
              className={cn(
                "flex items-center gap-3 rounded-[14px] border p-3 text-left transition",
                method === "wallet" ? "border-[#176B52] bg-[#EAF2ED]" : "border-[#D9E3D8]"
              )}
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-[#176B52] text-[#B8D96B]">
                <WalletIcon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-[#202923]">Mobility wallet</span>
                <span className="block text-[10px] text-[#647067]">
                  {walletInfo.loading ? "Checking balance…" : `Balance ${formatNaira(balance)}`}
                </span>
              </span>
              <span className={cn("grid h-5 w-5 place-items-center rounded-full border", method === "wallet" ? "border-[#176B52] bg-[#176B52] text-white" : "border-[#D9E3D8]")}>
                {method === "wallet" && <Check className="h-3 w-3" />}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMethod("checkout")}
              className={cn(
                "flex items-center gap-3 rounded-[14px] border p-3 text-left transition",
                method === "checkout" ? "border-[#176B52] bg-[#EAF2ED]" : "border-[#D9E3D8]"
              )}
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-[#E9EDE5] text-[#176B52]">
                <CreditCard className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-[#202923]">Card or bank transfer</span>
                <span className="block text-[10px] text-[#647067]">Secure checkout via the payment provider</span>
              </span>
              <span className={cn("grid h-5 w-5 place-items-center rounded-full border", method === "checkout" ? "border-[#176B52] bg-[#176B52] text-white" : "border-[#D9E3D8]")}>
                {method === "checkout" && <Check className="h-3 w-3" />}
              </span>
            </button>
          </div>
          {method === "wallet" && selectedPrice && !canPayWithWallet && walletReady && (
            <p className="mt-3 text-[11px] font-semibold text-[#A9650B]">
              Wallet balance is below {formatNaira(selectedPrice.amountKobo)}. Fund it to pay instantly.
            </p>
          )}
          {!walletReady && !walletInfo.loading && (
            <p className="mt-3 text-[11px] text-[#647067]">Wallet unavailable - use card or bank transfer.</p>
          )}
        </div>
      )}

      <PasscodeSheet
        open={passcodeFor !== null}
        onClose={() => setPasscodeFor(null)}
        onSubmit={passcodeFor === "checkout" ? startCheckout : payWithWallet}
        title={passcodeFor === "checkout" ? "Confirm payment" : "Confirm ticket purchase"}
        description={selectedPrice ? `${selectedPrice.name} · ${formatNaira(selectedPrice.amountKobo)}` : undefined}
      />

      {data && data.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#D9E3D8] bg-white/95 px-4 py-3 safe-bottom backdrop-blur">
          <div className="mx-auto max-w-md">
            <button
              onClick={primaryAction.onClick}
              disabled={!selected || submitting}
              className="flex h-[52px] w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white disabled:bg-[#647067]"
            >
              <span className="flex items-center gap-2">
                <primaryAction.icon className="h-4 w-4" /> {submitting ? "Processing…" : primaryAction.label}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="mt-2 flex items-center justify-center gap-1 text-[10px] text-[#647067]">
              <ShieldCheck className="h-3 w-3" /> Server-verified payment
            </p>
          </div>
        </div>
      )}
      <div className="h-24" />
    </div>
  );
}

function newIdempotencyKey(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  if (c && typeof c.getRandomValues === "function") {
    return Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function PriceCard({ price, selected, onSelect }: { price: TicketPrice; selected: boolean; onSelect: () => void }) {
  return (
    <button
      onClick={onSelect}
      className={cn(
        "w-full rounded-[18px] border p-4 text-left transition",
        selected ? "border-[#176B52] bg-[#EAF2ED] shadow-[0_10px_28px_rgba(23,107,82,0.08)]" : "border-[#D9E3D8] bg-white hover:border-[#E4EFD0]"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-bold text-[#202923]">{price.name}</p>
          <p className="mt-1 max-w-[220px] text-xs leading-relaxed text-[#647067]">{price.description.replace("[DEMO]", "").trim()}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold tabular-nums text-[#202923]">{formatNaira(price.amountKobo)}</p>
          <span className={cn("ml-auto mt-2 flex h-6 w-6 items-center justify-center rounded-full border", selected ? "border-[#176B52] bg-[#176B52] text-white" : "border-[#D9E3D8]")}>
            {selected && <Check className="h-3 w-3" />}
          </span>
        </div>
      </div>
    </button>
  );
}
