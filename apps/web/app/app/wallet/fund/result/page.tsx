"use client";

import { CheckCircle2, Clock3, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import type { WalletTransaction } from "@/lib/types";

function ResultBody() {
  const params = useSearchParams();
  const reference = params.get("reference") ?? "";
  const [tx, setTx] = useState<WalletTransaction | null>(null);
  const [mock, setMock] = useState(false);
  const [providerStatus, setProviderStatus] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(true);
  const [confirming, setConfirming] = useState(false);

  const verify = useCallback(async () => {
    if (!reference) {
      setVerifying(false);
      return;
    }
    try {
      const res = await api.wallet.verifyFunding(reference);
      setTx(res.transaction);
      setProviderStatus(res.providerStatus);
      setMock(res.mock);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not verify the payment.");
    } finally {
      setVerifying(false);
    }
  }, [reference]);

  useEffect(() => {
    void verify();
  }, [verify]);

  useEffect(() => {
    if (!tx || tx.status !== "PENDING") return;
    const timer = window.setInterval(() => void verify(), 5000);
    return () => window.clearInterval(timer);
  }, [tx, verify]);

  async function confirmMock() {
    setConfirming(true);
    try {
      await api.wallet.mockConfirmFunding(reference);
      await verify();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not confirm the demo payment.");
    } finally {
      setConfirming(false);
    }
  }

  const status = tx?.status;
  const tone =
    status === "SUCCESSFUL"
      ? { icon: CheckCircle2, ring: "bg-[#E8F5EC] text-[#16804A]", title: "Wallet funded" }
      : status === "FAILED"
        ? { icon: XCircle, ring: "bg-[#FCEAEA] text-[#C43D3D]", title: "Funding failed" }
        : { icon: Clock3, ring: "bg-[#FFF3D9] text-[#A9650B]", title: "Waiting for payment" };
  const Icon = tone.icon;

  return (
    <div className="mx-auto max-w-md pt-10 text-center">
      <span className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${tone.ring}`}>
        {verifying ? <Loader2 className="h-7 w-7 animate-spin" /> : <Icon className="h-7 w-7" />}
      </span>
      <h1 className="mt-5 text-2xl font-bold tracking-[-0.03em] text-[#202923]">
        {!reference ? "Missing payment reference" : tone.title}
      </h1>
      {tx && (
        <>
          <p className="mt-2 text-3xl font-bold tabular-nums text-[#202923]">{formatNaira(tx.amountKobo)}</p>
          <p className="mt-1 text-[11px] text-[#647067]">Reference {tx.reference}</p>
        </>
      )}
      <p className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-[#647067]">
        {!reference
          ? "Open this screen from the funding flow so we know which payment to check."
          : status === "SUCCESSFUL"
            ? "Payment verified with the provider. Your wallet balance has been credited."
            : status === "FAILED"
              ? "The provider did not complete this payment. Nothing was credited."
              : "We check the provider's records every few seconds. This screen updates automatically once the payment is confirmed."}
      </p>
      {providerStatus && status === "PENDING" && (
        <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#A9650B]">Provider: {providerStatus}</p>
      )}
      {error && <p className="mt-3 text-xs font-semibold text-[#C43D3D]">{error}</p>}

      {mock && status === "PENDING" && (
        <button
          type="button"
          onClick={confirmMock}
          disabled={confirming}
          className="mt-6 h-11 w-full rounded-full border border-[#176B52] text-sm font-bold text-[#176B52] disabled:opacity-60"
        >
          {confirming ? "Confirming…" : "Simulate successful payment (demo)"}
        </button>
      )}

      <div className="mt-8 grid gap-2">
        <Link href="/app/wallet" className="flex h-12 items-center justify-center rounded-full bg-[#176B52] text-sm font-bold text-white">
          Back to wallet
        </Link>
        <Link href="/app/wallet/history" className="flex h-12 items-center justify-center rounded-full border border-[#D9E3D8] text-sm font-bold text-[#176B52]">
          Transaction history
        </Link>
      </div>
    </div>
  );
}

export default function FundingResultPage() {
  return (
    <Suspense fallback={<div className="grid place-items-center pt-16"><Loader2 className="h-6 w-6 animate-spin text-[#176B52]" /></div>}>
      <ResultBody />
    </Suspense>
  );
}
