"use client";

import { ArrowLeft, ArrowRight, Check, CreditCard, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { TicketPrice } from "@/lib/types";
import { formatNaira } from "@/lib/format";
import { Alert, Skeleton, cn } from "@/components/ui";

export default function BuyPage() {
  const router = useRouter();
  const { data, loading, error } = useAsync(async () => (await api.ticketPrices.list()).ticketPrices, []);
  const [selected, setSelected] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [payError, setPayError] = useState("");

  async function onContinue() {
    if (!selected) return;
    setSubmitting(true);
    setPayError("");
    try {
      const res = await api.payments.initialize(selected);
      if (res.checkout.isMock) router.push(`/app/checkout/${res.payment.reference}`);
      else if (res.checkoutUrl) window.location.href = res.checkoutUrl;
      else router.push(`/app/checkout/${res.payment.reference}`);
    } catch (err) {
      setPayError(err instanceof ApiError ? err.message : "Could not start payment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app" className="grid h-10 w-10 place-items-center rounded-full border border-[#E2E8F0] bg-white text-[#475569]">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#0F172A]">Buy a ticket</h1>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-[22px] bg-[#0F172A] p-5 text-white">
        <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full border-[28px] border-white/[0.05]" />
        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#60A5FA]">Popular route</p>
        <p className="mt-3 flex items-center gap-2 text-xl font-bold">Campus Gate <ArrowRight className="h-4 w-4 text-[#60A5FA]" /> SUB Hub</p>
        <p className="mt-2 text-xs text-white/45">Choose a ticket below to continue to secure checkout.</p>
      </div>

      {loading && <div className="grid gap-3"><Skeleton className="h-28 rounded-[18px]" /><Skeleton className="h-28 rounded-[18px]" /></div>}
      {error && <Alert tone="danger" title="Couldn't load ticket prices">{error.message}</Alert>}
      {!loading && data?.length === 0 && (
        <div className="rounded-[18px] border border-dashed border-[#CBD5E1] bg-white py-10 text-center">
          <p className="text-sm font-bold text-[#0F172A]">No tickets available</p>
        </div>
      )}

      <div className="grid gap-3">
        {data?.map((price) => (
          <PriceCard key={price.id} price={price} selected={selected === price.id} onSelect={() => setSelected(price.id)} />
        ))}
      </div>
      {payError && <Alert tone="danger">{payError}</Alert>}

      {data && data.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-white/95 px-4 py-3 safe-bottom backdrop-blur">
          <div className="mx-auto max-w-md">
            <button
              onClick={onContinue}
              disabled={!selected || submitting}
              className="flex h-[52px] w-full items-center justify-between rounded-full bg-[#2563EB] px-5 text-sm font-bold text-white disabled:bg-[#94A3B8]"
            >
              <span className="flex items-center gap-2"><CreditCard className="h-4 w-4" /> Continue to payment</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="mt-2 flex items-center justify-center gap-1 text-[10px] text-[#475569]">
              <ShieldCheck className="h-3 w-3" /> Server-verified payment
            </p>
          </div>
        </div>
      )}
      <div className="h-24" />
    </div>
  );
}

function PriceCard({ price, selected, onSelect }: { price: TicketPrice; selected: boolean; onSelect: () => void }) {
  return (
    <button
      onClick={onSelect}
      className={cn(
        "w-full rounded-[18px] border p-4 text-left transition",
        selected ? "border-[#2563EB] bg-[#EFF6FF] shadow-[0_10px_28px_rgba(37,99,235,0.08)]" : "border-[#E2E8F0] bg-white hover:border-[#BFDBFE]"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-bold text-[#0F172A]">{price.name}</p>
          <p className="mt-1 max-w-[220px] text-xs leading-relaxed text-[#475569]">{price.description.replace("[DEMO]", "").trim()}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-[#0F172A]">{formatNaira(price.amountKobo)}</p>
          <span className={cn("ml-auto mt-2 flex h-6 w-6 items-center justify-center rounded-full border", selected ? "border-[#2563EB] bg-[#2563EB] text-white" : "border-[#CBD5E1]")}>
            {selected && <Check className="h-3 w-3" />}
          </span>
        </div>
      </div>
    </button>
  );
}
