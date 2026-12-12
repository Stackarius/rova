"use client";

import { ArrowLeft, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { WalletTransaction } from "@/lib/types";
import { Alert, Spinner } from "@/components/ui";
import { TransactionRow, TransactionSkeleton } from "@/features/wallet/ui";

const PAGE_SIZE = 25;

export default function WalletHistoryPage() {
  const [items, setItems] = useState<WalletTransaction[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (offset: number) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.wallet.transactions({ limit: PAGE_SIZE, offset });
      setItems((prev) => (offset === 0 || !prev ? res.transactions : [...prev, ...res.transactions]));
      setHasMore(res.hasMore);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load transactions.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app/wallet" className="grid h-10 w-10 place-items-center rounded-full border border-[#D9E3D8] bg-white text-[#647067]">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Transactions</h1>
        </div>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load transactions">
          {error}{" "}
          <button onClick={() => void load(0)} className="font-semibold underline">Retry</button>
        </Alert>
      )}

      {items === null ? (
        <TransactionSkeleton />
      ) : items.length === 0 ? (
        <div className="rounded-[18px] border border-dashed border-[#D9E3D8] bg-white py-12 text-center">
          <ReceiptText className="mx-auto h-6 w-6 text-[#647067]" />
          <p className="mt-2 text-sm font-bold text-[#202923]">No transactions yet</p>
          <p className="mt-1 text-xs text-[#647067]">Funding and ticket purchases will appear here.</p>
          <Link href="/app/wallet/fund" className="mt-4 inline-flex h-10 items-center rounded-full bg-[#176B52] px-5 text-xs font-bold text-white">
            Fund wallet
          </Link>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {items.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} />
            ))}
          </div>
          {hasMore && (
            <button
              type="button"
              onClick={() => void load(items.length)}
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#D9E3D8] text-sm font-bold text-[#176B52] disabled:opacity-60"
            >
              {busy ? <Spinner /> : "Load more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
