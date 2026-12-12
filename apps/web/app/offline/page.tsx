import Link from "next/link";
import { LogoMark } from "@/components/nav";

export default function OfflinePage() {
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[#F8FAFC] px-5">
      <div className="w-full max-w-md rounded-[26px] border border-[#E2E8F0] bg-white p-7 text-center shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
        <LogoMark className="mx-auto h-12 w-12 rounded-[14px] bg-[#0F172A] [&_svg]:h-6 [&_svg]:w-6" />
        <h1 className="mt-2 text-[30px] font-bold tracking-[-0.045em] text-[#0F172A]">You&rsquo;re offline</h1>
        <p className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-[#475569]">
          Reconnect to buy tickets and validate QR codes.
        </p>
        <Link href="/" className="mt-6 flex h-12 items-center justify-center rounded-full bg-[#2563EB] text-sm font-bold text-white">
          Retry connection
        </Link>
      </div>
    </div>
  );
}
