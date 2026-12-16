"use client";

import { ArrowLeft, ArrowRight, ShieldCheck, Wallet as WalletIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import { Spinner } from "@/components/ui";
import { PasscodeSheet } from "@/features/auth/passcode-sheet";

const QUICK_AMOUNTS = [20000, 50000, 100000, 200000]; // kobo

export default function FundWalletPage() {
  const router = useRouter();
  const { data, loading } = useAsync(() => api.wallet.get(), [], { cacheKey: "wallet" });
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [passcodeOpen, setPasscodeOpen] = useState(false);

  const min = data?.limits.minFundingKobo ?? 10000;
  const max = data?.limits.maxFundingKobo ?? 5000000;
  const amountKobo = Math.round(Number(amount || "0") * 100);
  const valid = Number.isFinite(amountKobo) && amountKobo >= min && amountKobo <= max;

  async function fundWithPasscode(passcode: string) {
    setSubmitting(true);
    try {
      const res = await api.wallet.fund(amountKobo, passcode);
      if (res.isMock) {
        router.push(`/app/wallet/fund/result?reference=${encodeURIComponent(res.transaction.reference)}`);
      } else if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
      } else {
        router.push(`/app/wallet/fund/result?reference=${encodeURIComponent(res.transaction.reference)}`);
      }
    } catch (err) {
      // Rethrown so the passcode sheet can show the reason and stay open.
      throw err instanceof ApiError ? err : new Error("Could not start funding.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app/wallet" className="grid h-10 w-10 place-items-center rounded-full border border-[#D9E3D8] bg-white text-[#647067]">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Fund wallet</h1>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-[22px] bg-[#202923] p-5 text-white">
        <div className="absolute -right-14 -top-14 h-36 w-36 rounded-full border-[24px] border-[#B8D96B]/15" />
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-[#176B52]">
            <WalletIcon className="h-5 w-5 text-[#B8D96B]" />
          </span>
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/60">Current balance</p>
            <p className="text-lg font-bold tabular-nums">
              {loading ? "…" : formatNaira(data?.wallet.balanceKobo ?? 0)}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-[22px] border border-[#D9E3D8] bg-white p-5">
        <label className="block">
          <span className="mb-2 block text-xs font-bold text-[#202923]">Amount (₦)</span>
          <input
            inputMode="decimal"
            type="number"
            min={min / 100}
            max={max / 100}
            step="1"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
            className="h-14 w-full rounded-[14px] border border-[#D9E3D8] bg-[#F4F2E9] px-4 text-2xl font-bold tabular-nums text-[#202923] outline-none focus:border-[#176B52]"
          />
        </label>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {QUICK_AMOUNTS.filter((v) => v >= min && v <= max).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setAmount(String(value / 100))}
              className="h-10 rounded-full border border-[#D9E3D8] text-[11px] font-bold text-[#176B52] transition-colors hover:border-[#B8D96B] hover:bg-[#EAF2ED]"
            >
              {formatNaira(value).replace(".00", "")}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[10px] text-[#647067]">
          Minimum {formatNaira(min)} · maximum {formatNaira(max)} per top-up.
        </p>
        {amount !== "" && !valid && (
          <p className="mt-2 text-[11px] font-semibold text-[#C43D3D]">
            Enter an amount between {formatNaira(min)} and {formatNaira(max)}.
          </p>
        )}

        <button
          type="button"
          onClick={() => setPasscodeOpen(true)}
          disabled={!valid || submitting}
          className="mt-5 flex h-[52px] w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-sm font-bold text-white disabled:bg-[#647067]"
        >
          <span className="flex items-center gap-2">
            {submitting ? <Spinner className="text-white" /> : <ArrowRight className="h-4 w-4" />}
            {submitting ? "Starting payment…" : "Continue to payment"}
          </span>
          <ShieldCheck className="h-4 w-4" />
        </button>
      </div>

      <PasscodeSheet
        open={passcodeOpen}
        onClose={() => setPasscodeOpen(false)}
        onSubmit={fundWithPasscode}
        title="Fund your wallet"
        description={`Authorize the ${formatNaira(amountKobo)} top-up.`}
      />

      <p className="px-2 text-center text-[10px] leading-relaxed text-[#647067]">
        You are only credited after the payment is verified server-side with the provider.
        A redirect or “success” screen alone never changes your balance.
      </p>
    </div>
  );
}
