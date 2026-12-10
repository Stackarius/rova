"use client";

import { ArrowLeft, CheckCircle2, CreditCard, Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Payment, Ticket } from "@/lib/types";
import { formatDateTime, formatNaira } from "@/lib/format";
import { paymentStatus } from "@/lib/status";
import { Alert, Badge, Button, Card, CardBody, Skeleton } from "@/components/ui";

interface CheckoutData {
  payment: Payment;
  ticket: Ticket | null;
  mock: boolean;
}

export default function CheckoutPage({ params }: { params: { reference: string } }) {
  const reference = params.reference;
  const router = useRouter();
  const { data, loading, error, setData } = useAsync<CheckoutData>(
    () => api.payments.verify(reference),
    [reference]
  );
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");

  useEffect(() => {
    if (data?.ticket) {
      router.replace(`/app/ticket/${data.ticket.id}`);
    }
  }, [data, router]);

  // Poll for confirmation when using a real provider (not mock).
  useEffect(() => {
    if (!data || data.ticket || data.mock) return;
    if (data.payment.status !== "PENDING") return;
    const id = setInterval(async () => {
      try {
        const res = await api.payments.verify(reference);
        setData(res);
        if (res.ticket) router.replace(`/app/ticket/${res.ticket.id}`);
      } catch {
        /* keep polling silently */
      }
    }, 5000);
    return () => clearInterval(id);
  }, [data, reference, router, setData]);

  async function onMockPay() {
    setPaying(true);
    setPayError("");
    try {
      const res = await api.payments.mockConfirm(reference);
      router.replace(`/app/ticket/${res.ticket.id}`);
    } catch (err) {
      setPayError(err instanceof ApiError ? err.message : "Payment could not be completed.");
    } finally {
      setPaying(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-40 rounded-lg" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link href="/app" className="inline-flex items-center gap-1 text-sm text-ink-muted">
          <ArrowLeft className="h-4 w-4" /> Back home
        </Link>
        <Alert tone="danger" title="Payment not found">
          {error?.message || "We could not find this payment."}
        </Alert>
      </div>
    );
  }

  const { payment, mock } = data;
  const status = paymentStatus(payment.status);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/app/buy" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-secondary">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-bold tracking-tight">Checkout</h1>
      </div>

      {mock && (
        <Alert tone="warn" title="Demo payment">
          This is a clearly-labelled mock checkout. No real money is moved and no card details are
          collected. In production this screen is replaced by the Novac checkout flow.
        </Alert>
      )}

      <Card>
        <CardBody className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-ink-muted">Amount</span>
            <span className="text-2xl font-bold tracking-tight">{formatNaira(payment.amountKobo)}</span>
          </div>
          <div className="h-px bg-line" />
          <Row label="Reference" value={payment.reference} mono />
          <Row label="Status" value={<Badge tone={status.tone}>{status.label}</Badge>} />
          <Row label="Provider" value={mock ? "Mock (demo)" : payment.provider} />
          <Row label="Created" value={formatDateTime(payment.createdAt)} />
        </CardBody>
      </Card>

      {payError && <Alert tone="danger">{payError}</Alert>}

      {payment.status === "SUCCESSFUL" ? (
        <div className="space-y-3">
          <div className="flex items-center justify-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-success">
            <CheckCircle2 className="h-4 w-4" /> Payment successful
          </div>
          <Button fullWidth size="lg" onClick={() => router.push("/app/tickets")}>
            View my tickets
          </Button>
        </div>
      ) : payment.status === "PENDING" ? (
        mock ? (
          <Button fullWidth size="lg" onClick={onMockPay} loading={paying}>
            <CreditCard className="h-4 w-4" /> Pay {formatNaira(payment.amountKobo)} (Demo)
          </Button>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Waiting for payment confirmation…
          </div>
        )
      ) : (
        <Alert tone="danger" title="Payment not completed">
          This payment is {status.label.toLowerCase()}. You can start a new purchase.
        </Alert>
      )}

      <p className="flex items-center justify-center gap-1 text-[11px] text-ink-muted">
        <ShieldCheck className="h-3 w-3" /> A ticket is issued only after server-side verification.
      </p>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className={mono ? "font-mono text-xs" : "font-medium"}>{value}</span>
    </div>
  );
}
