import Link from "next/link";
import { LogoMark } from "@/components/nav";

export default function OfflinePage() {
  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col items-center justify-center px-6 text-center">
      <LogoMark className="h-12 w-12 rounded-2xl [&_svg]:h-6 [&_svg]:w-6" />
      <h1 className="mt-6 text-2xl font-bold tracking-tight">You&rsquo;re offline</h1>
      <p className="mt-2 max-w-xs text-sm text-ink-muted">
        OAU Seat needs a connection to buy tickets and validate QR codes. Reconnect and try again.
      </p>
      <Link
        href="/"
        className="mt-6 rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-white focus-ring"
      >
        Retry
      </Link>
    </div>
  );
}
