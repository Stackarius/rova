"use client";

import { ArrowRight, History, Plus } from "lucide-react";
import Link from "next/link";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import { Alert, Skeleton } from "@/components/ui";
import { TransactionRow, TransactionSkeleton } from "@/features/wallet/ui";

export default function WalletPage() {
  const { data, loading, error, reload } = useAsync(() => api.wallet.get(), []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Mobility wallet</h1>
        <p className="mt-1 text-sm text-[#647067]">Pay for campus rides without repeating checkout.</p>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load your wallet">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">Retry</button>
        </Alert>
      )}

      {loading && !data ? (
        <Skeleton className="h-[210px] rounded-[24px]" />
      ) : data ? (
        <section className="relative overflow-hidden rounded-[24px] bg-[#176B52] p-6 text-white">
          <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full border-[26px] border-[#B8D96B]/20" />
          <div className="absolute -bottom-16 -left-10 h-36 w-36 rounded-full border-[22px] border-white/[0.06]" />
          <p className="relative text-[9px] font-bold uppercase tracking-[0.18em] text-[#B8D96B]">Available balance</p>
          <p className="relative mt-3 text-[38px] font-bold leading-none tracking-[-0.04em] tabular-nums">
            {formatNaira(data.wallet.balanceKobo)}
          </p>
          <p className="relative mt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">
            {data.wallet.currency} · {data.wallet.status}
          </p>
          <div className="relative mt-6 grid grid-cols-2 gap-2">
            <Link href="/app/wallet/fund" className="flex h-11 items-center justify-center gap-2 rounded-full bg-[#B8D96B] text-sm font-bold text-[#202923]">
              <Plus className="h-4 w-4" /> Fund wallet
            </Link>
            <Link href="/app/wallet/history" className="flex h-11 items-center justify-center gap-2 rounded-full border border-white/25 text-sm font-bold text-white">
              <History className="h-4 w-4" /> History
            </Link>
          </div>
        </section>
      ) : null}

      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#202923]">Recent transactions</h2>
          <Link href="/app/wallet/history" className="flex items-center gap-1 text-xs font-bold text-[#176B52]">
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="mt-3">
          {loading && !data ? (
            <TransactionSkeleton />
          ) : data && data.recentTransactions.length > 0 ? (
            <div className="space-y-2">
              {data.recentTransactions.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} />
              ))}
            </div>
          ) : (
            <div className="rounded-[18px] border border-dashed border-[#D9E3D8] bg-white py-10 text-center">
              <p className="text-sm font-bold text-[#202923]">No transactions yet</p>
              <p className="mt-1 text-xs text-[#647067]">Fund your wallet to buy your first ticket.</p>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-[18px] border border-[#D9E3D8] bg-[#EAF2ED] p-4">
        <p className="text-xs font-bold text-[#176B52]">How the wallet works</p>
        <p className="mt-1 text-[11px] leading-relaxed text-[#647067]">
          Your balance is held in an internal ledger. Every change - funding, ticket purchase or refund -
          is an immutable entry you can inspect in your history. This is a demo balance, not a regulated
          stored-value account.
        </p>
      </section>
    </div>
  );
}
