"use client";

import { ArrowLeft, ArrowRight, CheckCircle2, CreditCard, Loader2, ShieldCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Payment, Ticket } from "@/lib/types";
import { formatDateTime, formatNaira } from "@/lib/format";
import { paymentStatus } from "@/lib/status";
import { Alert, Skeleton, cn } from "@/components/ui";

interface CheckoutData { payment: Payment; ticket: Ticket | null; mock: boolean; }

export default function CheckoutPage({ params }: { params: { reference: string } }) {
  const reference = params.reference;
  const router = useRouter();
  const { data, loading, error, setData } = useAsync<CheckoutData>(() => api.payments.verify(reference), [reference]);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");

  useEffect(() => { if (data?.ticket) router.replace(`/app/ticket/${data.ticket.id}`); }, [data, router]);
  useEffect(() => {
    if (!data || data.ticket || data.mock || data.payment.status !== "PENDING") return;
    const id = setInterval(async () => {
      try {
        const res = await api.payments.verify(reference);
        setData(res);
        if (res.ticket) router.replace(`/app/ticket/${res.ticket.id}`);
      } catch {}
    }, 5000);
    return () => clearInterval(id);
  }, [data, reference, router, setData]);

  async function onMockPay() {
    setPaying(true); setPayError("");
    try {
      const res = await api.payments.mockConfirm(reference);
      router.replace(`/app/ticket/${res.ticket.id}`);
    } catch (err) {
      setPayError(err instanceof ApiError ? err.message : "Payment could not be completed.");
    } finally { setPaying(false); }
  }

  if (loading) return <div className="space-y-3"><Skeleton className="h-10 w-40 rounded-lg" /><Skeleton className="h-64 rounded-[22px]" /></div>;
  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link href="/app" className="flex items-center gap-2 text-sm font-bold text-[#647067]"><ArrowLeft className="h-4 w-4" /> Back home</Link>
        <Alert tone="danger" title="Payment not found">{error?.message || "We could not find this payment."}</Alert>
      </div>
    );
  }

  const { payment, mock } = data;
  const status = paymentStatus(payment.status);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app/buy" className="grid h-10 w-10 place-items-center rounded-full border border-[#D9E3D8] bg-white"><ArrowLeft className="h-4 w-4" /></Link>
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Checkout</h1>
        </div>
      </div>

      {mock && (
        <div className="rounded-[16px] border border-[#F5DFAE] bg-[#FFF3D9] px-4 py-3 text-xs leading-relaxed text-[#8A5209]">
          Demo payment — no real money is moved and no card details are collected.
        </div>
      )}

      <div className="overflow-hidden rounded-[22px] border border-[#D9E3D8] bg-white">
        <div className="flex items-end justify-between bg-[#202923] p-5 text-white">
          <div>
            <p className="text-[8px] font-bold uppercase tracking-[0.14em] text-white/60">Amount</p>
            <p className="mt-2 text-[32px] font-bold tracking-[-0.04em]">{formatNaira(payment.amountKobo)}</p>
          </div>
          <span className={cn("rounded-full px-2.5 py-1 text-[8px] font-bold uppercase", payment.status === "SUCCESSFUL" ? "bg-[#E8F5EC] text-[#16804A]" : "bg-white/10 text-white/70")}>
            {status.label}
          </span>
        </div>
        <div className="divide-y divide-[#E9EDE5] px-5">
          <Row label="Reference" value={payment.reference} mono />
          <Row label="Provider" value={mock ? "Mock (demo)" : payment.provider} />
          <Row label="Created" value={formatDateTime(payment.createdAt)} />
        </div>
      </div>

      {payError && <Alert tone="danger">{payError}</Alert>}

      {payment.status === "SUCCESSFUL" ? (
        <div className="space-y-3">
          <div className="flex items-center justify-center gap-2 rounded-[16px] bg-[#E8F5EC] px-4 py-3 text-sm font-bold text-[#16804A]"><CheckCircle2 className="h-4 w-4" /> Payment successful</div>
          <Link href="/app/tickets" className="flex h-12 items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white">View my tickets <ArrowRight className="h-4 w-4" /></Link>
        </div>
      ) : payment.status === "PENDING" ? (
        mock ? (
          <button onClick={onMockPay} disabled={paying} className="flex h-[52px] w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white">
            <span className="flex items-center gap-2">{paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />} Pay {formatNaira(payment.amountKobo)}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-[16px] border border-[#D9E3D8] bg-white px-4 py-4 text-sm text-[#647067]"><Loader2 className="h-4 w-4 animate-spin" /> Waiting for confirmation</div>
        )
      ) : (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-[16px] border border-[#EFC2C2] bg-[#FCEAEA] px-4 py-3 text-sm text-[#C43D3D]"><XCircle className="mt-0.5 h-4 w-4 shrink-0" /> This payment is {status.label.toLowerCase()} and no ticket was issued.</div>
          <Link href="/app/buy" className="flex h-12 items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white">Start a new purchase <ArrowRight className="h-4 w-4" /></Link>
        </div>
      )}

      <p className="flex items-center justify-center gap-1 text-[10px] text-[#647067]"><ShieldCheck className="h-3 w-3" /> Ticket issued only after server verification.</p>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-sm">
      <span className="text-[#647067]">{label}</span>
      <span className={mono ? "font-mono text-[10px] text-[#202923]" : "font-bold text-[#202923]"}>{value}</span>
    </div>
  );
}
