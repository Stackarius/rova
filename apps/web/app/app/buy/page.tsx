"use client";

import { ArrowLeft, Check, CreditCard, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { TicketPrice } from "@/lib/types";
import { formatNaira } from "@/lib/format";
import { Alert, Badge, Button, EmptyState, Skeleton } from "@/components/ui";

export default function BuyPage() {
  const router = useRouter();
  const { data, loading, error } = useAsync(async () => {
    const res = await api.ticketPrices.list();
    return res.ticketPrices;
  }, []);
  const [selected, setSelected] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [payError, setPayError] = useState("");

  async function onContinue() {
    if (!selected) return;
    setSubmitting(true);
    setPayError("");
    try {
      const res = await api.payments.initialize(selected);
      if (res.checkout.isMock) {
        router.push(`/app/checkout/${res.payment.reference}`);
      } else if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
      } else {
        router.push(`/app/checkout/${res.payment.reference}`);
      }
    } catch (err) {
      setPayError(err instanceof ApiError ? err.message : "Could not start payment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/app" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-secondary">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight">Buy a ticket</h1>
          <p className="text-xs text-ink-muted">Select a ticket type to continue.</p>
        </div>
      </div>

      <Alert tone="warn">
        Ticket prices shown are demonstration values. Buying a ticket does not reserve a seat or a
        specific departure — buses depart when full.
      </Alert>

      {loading && (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      )}

      {error && (
        <Alert tone="danger" title="Couldn’t load ticket prices">
          {error.message}
        </Alert>
      )}

      {!loading && data && data.length === 0 && (
        <EmptyState title="No tickets available" description="An administrator has not configured any ticket prices yet." />
      )}

      <div className="space-y-3">
        {data?.map((price) => (
          <PriceCard
            key={price.id}
            price={price}
            selected={selected === price.id}
            onSelect={() => setSelected(price.id)}
          />
        ))}
      </div>

      {payError && <Alert tone="danger">{payError}</Alert>}

      {data && data.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 p-4 backdrop-blur safe-bottom">
          <div className="mx-auto max-w-md">
            <Button fullWidth size="lg" onClick={onContinue} loading={submitting} disabled={!selected}>
              <CreditCard className="h-4 w-4" />
              Continue to payment
            </Button>
            <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-ink-muted">
              <ShieldCheck className="h-3 w-3" /> Payment is verified on the server before a ticket is issued.
            </p>
          </div>
        </div>
      )}
      <div className="h-20" />
    </div>
  );
}

function PriceCard({
  price,
  selected,
  onSelect
}: {
  price: TicketPrice;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      className={`w-full rounded-2xl border p-4 text-left transition-colors focus-ring ${
        selected ? "border-ink bg-surface-muted" : "border-line bg-white hover:bg-surface-muted"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-base font-semibold text-ink">{price.name}</p>
            {price.description.includes("DEMO") && <Badge tone="outline">Demo</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink-muted">{price.description.replace("[DEMO]", "").trim()}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold tracking-tight">{formatNaira(price.amountKobo)}</p>
          <span
            className={`mt-1 inline-flex h-5 w-5 items-center justify-center rounded-full border ${
              selected ? "border-ink bg-ink text-white" : "border-line"
            }`}
          >
            {selected && <Check className="h-3 w-3" />}
          </span>
        </div>
      </div>
    </button>
  );
}
