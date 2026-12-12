"use client";

import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { cn } from "@/components/ui";
import { formatDateTime, formatNaira } from "@/lib/format";
import type { WalletTransaction } from "@/lib/types";

const STATUS_STYLES: Record<string, string> = {
  SUCCESSFUL: "bg-[#E8F5EC] text-[#16804A]",
  PENDING: "bg-[#FFF3D9] text-[#A9650B]",
  FAILED: "bg-[#FCEAEA] text-[#C43D3D]",
  REVERSED: "bg-[#E9EDE5] text-[#647067]"
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide", STATUS_STYLES[status] ?? "bg-[#E9EDE5] text-[#647067]")}>
      {status}
    </span>
  );
}

export function typeLabel(type: string): string {
  switch (type) {
    case "FUNDING":
      return "Wallet funding";
    case "TICKET_PURCHASE":
      return "Ticket purchase";
    case "REFUND":
      return "Refund";
    case "ADJUSTMENT":
      return "Adjustment";
    default:
      return type;
  }
}

export function signedAmount(tx: WalletTransaction): string {
  const sign = tx.direction === "CREDIT" ? "+" : "−";
  return `${sign}${formatNaira(tx.amountKobo)}`;
}

export function TransactionRow({ tx }: { tx: WalletTransaction }) {
  const credit = tx.direction === "CREDIT";
  return (
    <Link
      href={`/app/wallet/transactions/${tx.id}`}
      className="flex items-center gap-3 rounded-[16px] border border-[#D9E3D8] bg-white p-3.5 transition-colors hover:border-[#B8D96B]"
    >
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", credit ? "bg-[#E8F5EC] text-[#16804A]" : "bg-[#EAF2ED] text-[#176B52]")}>
        {credit ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-[#202923]">{tx.description || typeLabel(tx.type)}</p>
        <p className="mt-0.5 text-[10px] text-[#647067]">{formatDateTime(tx.createdAt)} · {typeLabel(tx.type)}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("text-sm font-bold tabular-nums", credit ? "text-[#16804A]" : "text-[#202923]")}>{signedAmount(tx)}</p>
        <div className="mt-1"><StatusBadge status={tx.status} /></div>
      </div>
    </Link>
  );
}

export function TransactionSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[66px] animate-pulse rounded-[16px] border border-[#D9E3D8] bg-white" />
      ))}
    </div>
  );
}
