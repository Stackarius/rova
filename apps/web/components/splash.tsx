"use client";

import { Bus } from "lucide-react";

/**
 * Branded launch splash - shown while the session resolves and as the route
 * loading fallback. It mirrors what the PWA shows at launch (forest field,
 * lime accent) so the hand-off from the OS splash feels seamless.
 */
export function SplashScreen() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-[#176B52] text-white"
    >
      <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full border-[40px] border-[#B8D96B]/20" aria-hidden />
      <div className="absolute -bottom-28 -left-24 h-64 w-64 rounded-full border-[36px] border-white/[0.06]" aria-hidden />
      <div className="relative flex flex-col items-center">
        <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-white text-[#176B52] shadow-[0_20px_50px_rgba(0,0,0,0.25)]">
          <Bus className="h-8 w-8" strokeWidth={2.2} />
        </span>
        <p className="mt-5 text-2xl font-bold tracking-[-0.03em]">ROVA</p>
        <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.22em] text-[#B8D96B]">
          Campus mobility
        </p>
        <div className="mt-8 flex items-center gap-1.5" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#B8D96B]"
              style={{ animationDelay: `${i * 150}ms` }}
            />
          ))}
        </div>
        <span className="sr-only">Loading ROVA</span>
      </div>
    </div>
  );
}
