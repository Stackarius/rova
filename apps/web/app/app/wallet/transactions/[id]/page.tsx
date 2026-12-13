"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { formatDateTime, formatNaira } from "@/lib/format";
import { Alert, Skeleton } from "@/components/ui";
import { StatusBadge, signedAmount, typeLabel } from "@/features/wallet/ui";

export default function WalletTransactionPage() {
  const params = useParams<{ id: string }>();
  const { data, loading, error, reload } = useAsync(
    () => api.wallet.transaction(params.id),
    [params.id],
    { cacheKey: `wallet-tx:${params.id}` }
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app/wallet/history" className="grid h-10 w-10 place-items-center rounded-full border border-[#D9E3D8] bg-white text-[#647067]">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="mt-1 text-[22px] font-bold tracking-[-0.03em] text-[#202923]">Transaction</h1>
        </div>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load transaction">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">Retry</button>
        </Alert>
      )}

      {loading && !data ? (
        <Skeleton className="h-[320px] rounded-[20px]" />
      ) : data ? (
        <div className="rounded-[22px] border border-[#D9E3D8] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#647067]">{typeLabel(data.transaction.type)}</p>
              <p className={`mt-2 text-3xl font-bold tabular-nums ${data.transaction.direction === "CREDIT" ? "text-[#16804A]" : "text-[#202923]"}`}>
                {signedAmount(data.transaction)}
              </p>
            </div>
            <StatusBadge status={data.transaction.status} />
          </div>

          <dl className="mt-5 space-y-3 border-t border-[#D9E3D8] pt-4">
            <DetailRow label="Reference" value={data.transaction.reference} mono />
            <DetailRow label="Date" value={formatDateTime(data.transaction.createdAt)} />
            <DetailRow label="Amount" value={formatNaira(data.transaction.amountKobo)} />
            <DetailRow label="Currency" value={data.transaction.currency} />
            <DetailRow label="Direction" value={data.transaction.direction} />
            <DetailRow label="Description" value={data.transaction.description || "—"} />
            {data.transaction.provider && <DetailRow label="Provider" value={data.transaction.provider} />}
            {data.transaction.providerReference && (
              <DetailRow label="Provider reference" value={data.transaction.providerReference} mono />
            )}
            {data.ticketCode && (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-[#647067]">Ticket</dt>
                <dd className="text-right text-xs font-semibold text-[#176B52]">
                  <Link href={`/app/tickets`} className="underline">{data.ticketCode}</Link>
                </dd>
              </div>
            )}
            {data.transaction.relatedTransactionId && (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-[#647067]">Original transaction</dt>
                <dd className="text-right text-xs font-semibold text-[#176B52]">
                  <Link href={`/app/wallet/transactions/${data.transaction.relatedTransactionId}`} className="underline">View</Link>
                </dd>
              </div>
            )}
            <DetailRow label="Last updated" value={formatDateTime(data.transaction.updatedAt)} />
          </dl>
        </div>
      ) : null}
    </div>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-[#647067]">{label}</dt>
      <dd className={`max-w-[65%] break-all text-right text-xs font-semibold text-[#202923] ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}
