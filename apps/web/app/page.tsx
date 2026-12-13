"use client";

import {
  ArrowRight,
  Bus,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  House,
  Info,
  LayoutDashboard,
  MapPin,
  QrCode,
  ScanLine,
  Share2,
  Sparkles,
  Ticket,
  UserPlus
} from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { useAuth, roleHome } from "@/features/auth/auth-context";
import { Button, Spinner, cn } from "@/components/ui";
import { LogoMark } from "@/components/nav";
import { Reveal } from "@/components/motion";

const LandingBusScene = dynamic(
  () => import("@/components/transport/LandingBusScene").then((module) => module.LandingBusScene),
  { ssr: false }
);

const QR_SIZE = 15;

function finder(ox: number, oy: number, x: number, y: number): boolean | null {
  const dx = x - ox;
  const dy = y - oy;
  if (dx < 0 || dx > 6 || dy < 0 || dy > 6) return null;
  const edge = dx === 0 || dx === 6 || dy === 0 || dy === 6;
  const center = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
  return edge || center;
}

const QR_CELLS: boolean[] = (() => {
  const cells: boolean[] = [];
  for (let y = 0; y < QR_SIZE; y++) {
    for (let x = 0; x < QR_SIZE; x++) {
      const f = finder(0, 0, x, y) ?? finder(8, 0, x, y) ?? finder(0, 8, x, y);
      cells.push(f !== null ? f : (x * 3 + y * 5 + x * y) % 7 < 3);
    }
  }
  return cells;
})();

const TICKET_STAGES = [
  {
    title: "Buy your ticket",
    body: "Choose your campus corridor and confirm payment in seconds."
  },
  {
    title: "Receive your QR code",
    body: "Your encrypted pass appears immediately with route and fare details."
  },
  {
    title: "Scan when boarding",
    body: "Show the QR at the shuttle door for instant boarding validation."
  },
  {
    title: "Scan again at drop-off",
    body: "Complete the journey cleanly and update station seat capacity."
  }
];

const FLEET_STATIONS = [
  {
    name: "Campus Gate",
    detail: "4 buses staged · 38 queued riders",
    state: "High demand",
    tone: "danger" as const
  },
  {
    name: "SUB Hub",
    detail: "3 buses staged · 19 queued riders",
    state: "Balanced",
    tone: "ok" as const
  },
  {
    name: "Academic Area",
    detail: "3 buses staged · 14 queued riders",
    state: "Balanced",
    tone: "ok" as const
  },
  {
    name: "Angola & Fajuyi",
    detail: "2 buses staged · 27 queued riders",
    state: "Building",
    tone: "warn" as const
  }
];

const CORRIDORS = [
  { label: "Gate", value: 68 },
  { label: "SUB", value: 42 },
  { label: "Academic", value: 30 },
  { label: "Halls", value: 18 }
];

export default function LandingPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) router.replace(roleHome(user.role));
  }, [user, loading, router]);

  if (loading || user) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-white">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-white">
      <SiteHeader />
      <main>
        <Hero />
        <ChallengeSection />
        <TicketingSection />
        <FleetSection />
        <CommunityQueueSection />
        <QueueCardSection />
        <HowItWorksSection />
      </main>
      <SiteFooter />
    </div>
  );
}

/* -------------------------------- Header -------------------------------- */

function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#D9E3D8]/80 bg-white safe-top">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:px-10 xl:px-12">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-[#202923] text-white shadow-[0_8px_24px_rgba(32,41,35,0.12)]">
            <Bus className="h-[18px] w-[18px]" strokeWidth={2.2} />
          </span>
          <div>
            <span className="block text-[15px] font-bold tracking-[-0.02em] text-[#202923]">ROVA</span>
            <span className="hidden text-[8px] font-bold uppercase tracking-[0.16em] text-[#647067] sm:block">Campus mobility</span>
          </div>
        </Link>

        <nav className="hidden items-center rounded-full border border-[#D9E3D8] bg-[#F4F2E9] p-1 text-[13px] font-semibold text-[#647067] md:flex">
          <a href="#challenge" className="rounded-full px-4 py-2 transition-colors hover:bg-white hover:text-[#202923]">
            About
          </a>
          <a href="#tickets" className="rounded-full px-4 py-2 transition-colors hover:bg-white hover:text-[#202923]">
            Digital tickets
          </a>
          <a href="#fleet" className="rounded-full px-4 py-2 transition-colors hover:bg-white hover:text-[#202923]">
            Fleet
          </a>
          <a href="#queue-card" className="rounded-full px-4 py-2 transition-colors hover:bg-white hover:text-[#202923]">
            Queue card
          </a>
          <a href="#how" className="rounded-full px-4 py-2 transition-colors hover:bg-white hover:text-[#202923]">
            How it works
          </a>
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden h-10 items-center px-3 text-[13px] font-bold text-[#647067] transition-colors hover:text-[#202923] sm:flex"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="flex h-10 items-center gap-2 rounded-full bg-[#176B52] px-4 text-[13px] font-bold text-white shadow-[0_10px_24px_rgba(23,107,82,0.18)] transition-transform hover:-translate-y-0.5"
          >
            Get started
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </header>
  );
}

/* --------------------------------- Hero --------------------------------- */

function Hero() {
  return (
    <section id="hero" className="relative isolate overflow-hidden bg-white text-ink">
      <HeroBackdrop />

      <div className="relative mx-auto grid min-h-[660px] max-w-7xl items-center gap-2 px-5 pb-8 pt-12 sm:px-8 md:min-h-[700px] lg:grid-cols-[0.82fr_1.18fr] lg:gap-0 lg:px-10 lg:pb-10 lg:pt-12 xl:px-12">
        <Reveal>
          <h1 className="max-w-[650px] text-[clamp(3.2rem,8.4vw,6.6rem)] font-bold leading-[0.88] tracking-[-0.065em] lg:text-[clamp(4.2rem,6.2vw,6.8rem)]">
            Campus transportation.
            <span className="mt-2 block text-[#176B52]">Reimagined.</span>
          </h1>
          <p className="mt-7 max-w-md text-base leading-relaxed text-ink-muted sm:text-lg">
            Your campus. Your journey. One digital ticket.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3 sm:gap-4">
            <Link href="/register">
              <button className="group inline-flex h-14 items-center justify-center gap-3 rounded-full bg-[#176B52] px-7 text-[15px] font-bold text-white shadow-sm transition-transform duration-300 hover:-translate-y-0.5 focus-ring">
                Get Started
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#176B52]">
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </button>
            </Link>
            <a
              href="#how"
              className="group inline-flex h-14 items-center gap-2.5 rounded-full px-4 text-[15px] font-semibold text-ink-muted transition-colors hover:text-ink sm:px-5"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full border border-ink/15 bg-ink/[0.03]">
                <span className="ml-0.5 h-0 w-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-ink" />
              </span>
              See How It Works
            </a>
          </div>
        </Reveal>

        <Reveal delay={0.12} className="relative -mx-5 mt-4 h-[390px] sm:-mx-8 sm:h-[440px] lg:-mr-10 lg:ml-[-50px] lg:mt-0 lg:h-[520px] xl:-mr-12 xl:h-[550px]">
          <HeroPassCard />
        </Reveal>
      </div>

      {/* <div className="relative border-t border-white/10">
        <div className="no-scrollbar mx-auto flex max-w-6xl items-center gap-5 overflow-x-auto px-5 py-3 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/30 sm:px-8">
          <span className="flex shrink-0 items-center gap-2 text-white/55">
            <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-primary-light" />
            Live network
          </span>
          {["Campus Gate", "SUB Hub", "Academic Area", "Angola Hall", "Fajuyi Hall"].map(
            (station, i) => (
              <span key={station} className="flex shrink-0 items-center gap-5">
                {i > 0 && <ArrowRight className="h-2.5 w-2.5 text-white/20" />}
                {station}
              </span>
            )
          )}
          <span className="ml-auto hidden shrink-0 sm:block">Ile-Ife, Nigeria</span>
        </div>
      </div> */}
    </section>
  );
}

function HeroBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
    </div>
  );
}

function HeroPassCard() {
  return (
    <div className="relative h-full w-full">
      <svg
        className="absolute inset-x-0 bottom-[-4%] h-[76%] w-full opacity-100"
        viewBox="0 0 760 420"
        fill="none"
        aria-hidden
      >
        <path d="M-40 340C90 210 210 350 350 250C490 150 586 118 800 242" stroke="#176B52" strokeWidth="92" strokeLinecap="round" />
        <path d="M-40 340C90 210 210 350 350 250C490 150 586 118 800 242" stroke="#B8D96B" strokeWidth="2" strokeDasharray="8 16" opacity="0.75" />
      </svg>

      <div className="absolute left-[5%] top-[18%] z-20 h-[12px] w-[12px] rounded-full border-[3px] border-[#176B52] bg-white shadow-[0_0_0_6px_rgba(23,107,82,0.10)] sm:left-[8%]" />
      <div className="absolute right-[11%] top-[29%] z-20 h-[12px] w-[12px] rounded-full border-[3px] border-[#16804A] bg-white shadow-[0_0_0_6px_rgba(22,128,74,0.10)]" />

      <motion.div
        className="absolute inset-x-0 bottom-[8%] z-10 h-[62%] sm:bottom-[6%] sm:h-[68%] lg:inset-x-[8%] lg:bottom-[12%] lg:h-[58%] xl:inset-x-[10%] xl:h-[62%]"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      >
        <div id="landing-bus-model" className="h-full w-full">
          <LandingBusScene />
        </div>
      </motion.div>

      <motion.div
        className="absolute bottom-[7%] right-[2%] z-30 w-[118px] rotate-[7deg] rounded-[24px] border-[5px] border-[#202923] bg-white p-1 shadow-[0_24px_60px_rgba(0,0,0,0.36)] sm:bottom-[11%] sm:right-[4%] sm:w-[150px] lg:bottom-[13%] lg:right-[1%] lg:w-[166px]"
        initial={{ opacity: 0, y: 14, rotate: 10 }}
        animate={{ opacity: 1, y: 0, rotate: 7 }}
        transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="overflow-hidden rounded-[17px] bg-[#F4F2E9] text-[#202923]">
          <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
            <span className="text-[7px] font-bold uppercase tracking-[0.16em] text-ink-muted">ROVA</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[#16804A]" />
          </div>
          <div className="mx-2 mt-1 rounded-xl bg-[#176B52] px-3 py-3 text-white">
            <p className="text-[7px] font-semibold uppercase tracking-[0.12em] text-white/70">Digital ticket</p>
            <p className="mt-1 text-[11px] font-bold leading-tight sm:text-[13px]">Gate → SUB</p>
          </div>
          <div className="grid grid-cols-[1fr_48px] items-end gap-2 px-3 py-3 sm:grid-cols-[1fr_58px]">
            <div>
              <p className="flex items-center gap-1 text-[7px] font-semibold uppercase tracking-[0.1em] text-[#16804A]">
                <span className="h-1 w-1 rounded-full bg-[#16804A]" /> Valid today
              </p>
              <p className="mt-1 text-[9px] font-bold sm:text-[11px]">14:05 PM</p>
              <p className="mt-1 text-[7px] text-ink-muted">Seat 04</p>
            </div>
            <div className="grid aspect-square place-items-center rounded-lg bg-white p-1 shadow-sm">
              <div className="grid h-full w-full grid-cols-5 gap-[2px]">
                {Array.from({ length: 25 }).map((_, i) => (
                  <span key={i} className={(i * 7 + i * i) % 5 < 2 ? "bg-[#202923]" : "bg-transparent"} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </motion.div>

    </div>
  );
}

function ShuttleIllustration() {
  return (
    <svg
      viewBox="0 0 600 300"
      className="w-full"
      role="img"
      aria-label="Illustration of an ROVA campus shuttle"
    >
      <defs>
        <linearGradient id="shuttleBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f5f5f5" />
          <stop offset="55%" stopColor="#d4d4d4" />
          <stop offset="100%" stopColor="#9a9a9a" />
        </linearGradient>
        <linearGradient id="shuttleGlass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a2a2a" />
          <stop offset="100%" stopColor="#0a0a0a" />
        </linearGradient>
        <radialGradient id="shuttleShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="300" cy="272" rx="235" ry="16" fill="url(#shuttleShadow)" />

      <rect x="76" y="84" width="448" height="156" rx="32" fill="url(#shuttleBody)" />
      <path
        d="M108 92 H 470"
        stroke="#ffffff"
        strokeOpacity="0.7"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="96" y="102" width="356" height="62" rx="14" fill="url(#shuttleGlass)" />
      {[150, 208, 266, 324, 382].map((x) => (
        <line key={x} x1={x} y1="104" x2={x} y2="162" stroke="#3f3f3f" />
      ))}
      <path
        d="M468 102 h 30 a 12 12 0 0 1 12 12 v 36 a 12 12 0 0 1 -12 12 h -30 z"
        fill="url(#shuttleGlass)"
      />
      <rect x="292" y="102" width="42" height="102" rx="5" fill="#202923" stroke="#176B52" />
      <line x1="313" y1="106" x2="313" y2="200" stroke="#333333" />
      <line
        x1="92"
        y1="188"
        x2="512"
        y2="188"
        stroke="#176B52"
        strokeOpacity="0.9"
        strokeWidth="2"
      />
      <rect x="502" y="198" width="18" height="10" rx="5" fill="#ffffff" />
      <rect x="82" y="198" width="8" height="12" rx="3" fill="#8a1f1f" />
      <rect x="76" y="228" width="448" height="20" rx="10" fill="#1a1a1a" />
      <text x="120" y="216" fill="#5a5a5a" fontSize="10" fontWeight="700" letterSpacing="2">
        ROVA
      </text>
      {[170, 430].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy={248} r="32" fill="#0b0b0b" />
          <circle cx={cx} cy={248} r="15" fill="#242424" stroke="#4a4a4a" />
          <circle cx={cx} cy={248} r="5" fill="#6b6b6b" />
        </g>
      ))}
    </svg>
  );
}

/* ------------------------------- Challenge ------------------------------- */

function ChallengeSection() {
  return (
    <section id="challenge" className="scroll-mt-20 overflow-hidden bg-[#F4F2E9]">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-24 xl:px-12">
        <Reveal>
          <div className="grid gap-6 lg:grid-cols-[1.3fr_0.7fr] lg:items-end">
            <h2 className="max-w-[780px] text-[clamp(2.9rem,6.5vw,5.8rem)] font-bold leading-[0.92] tracking-[-0.06em] text-[#202923]">
              Less waiting. Better movement.
              <span className="block text-[#176B52]">A smarter campus.</span>
            </h2>
            <p className="max-w-md text-base leading-relaxed text-[#647067] lg:pb-2">
              ROVA connects digital transport ticketing, campus queue intelligence and fleet
              coordination to make getting around campus more predictable.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid gap-3 md:grid-cols-12">
          <Reveal className="md:col-span-5">
            <SolutionCard
              icon={QrCode}
              number="01"
              title="Digital Ticketing"
              body="Buy with your Mobility Wallet or card, carry QR passes on your phone and board with server-verified scans."
              tone="dark"
            />
          </Reveal>
          <Reveal delay={0.07} className="md:col-span-3">
            <SolutionCard
              icon={Clock}
              number="02"
              title="Queue Intelligence"
              body="Live positions, wait estimates and confidence from community reports - with alerts when your line moves."
              tone="forest"
            />
          </Reveal>
          <Reveal delay={0.14} className="md:col-span-4">
            <SolutionCard
              icon={LayoutDashboard}
              number="03"
              title="Smarter Fleet Coordination"
              body="Coordinators see demand, approve transfers and follow every deployment from proposal to return."
              tone="light"
            />
          </Reveal>
        </div>

        <Reveal delay={0.2}>
          <div className="mt-4 flex flex-wrap gap-2">
            {[
              "Mobility wallet",
              "Wallet refunds",
              "Live queue updates",
              "Push alerts",
              "Offline-ready PWA",
              "Role-based access",
              "Admin console"
            ].map((feature) => (
              <span key={feature} className="rounded-full border border-[#D9E3D8] bg-white px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[#647067]">
                {feature}
              </span>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function SolutionCard({
  icon: Icon,
  number,
  title,
  body,
  tone
}: {
  icon: typeof QrCode;
  number: string;
  title: string;
  body: string;
  tone: "dark" | "forest" | "light";
}) {
  const tones = {
    dark: "min-h-[390px] bg-[#202923] text-white",
    forest: "min-h-[390px] bg-[#176B52] text-white",
    light: "min-h-[390px] bg-white text-[#202923] border border-[#D9E3D8]"
  };

  return (
    <motion.article
      className={cn("group relative flex h-full flex-col overflow-hidden rounded-[24px] p-6 sm:p-7", tones[tone])}
      whileHover={{ y: -5 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
    >
      <div className="flex items-center justify-between">
        <span className={cn("text-[10px] font-bold uppercase tracking-[0.16em]", tone === "light" ? "text-[#647067]" : "text-white/55")}>
          {number}
        </span>
        <span className={cn(
          "flex h-11 w-11 items-center justify-center rounded-full border",
          tone === "light" ? "border-[#D9E3D8] bg-[#F4F2E9] text-[#176B52]" : "border-white/15 bg-white/[0.07] text-[#B8D96B]"
        )}>
          <Icon className="h-5 w-5" />
        </span>
      </div>

      <div className="mt-auto pt-20">
        <h3 className="max-w-[280px] text-[clamp(1.8rem,3vw,2.55rem)] font-bold leading-[1] tracking-[-0.04em]">
          {title}
        </h3>
        <p className={cn("mt-4 max-w-sm text-sm leading-relaxed", tone === "light" ? "text-[#647067]" : "text-white/62")}>
          {body}
        </p>
      </div>

      <span className={cn(
        "absolute -right-12 top-[38%] h-32 w-32 rounded-full border",
        tone === "light" ? "border-[#E4EFD0]" : "border-white/10"
      )} />
    </motion.article>
  );
}

function CampusJourneyVisual() {
  const journeyRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: journeyRef,
    offset: ["start end", "end start"]
  });
  const busX = useTransform(scrollYProgress, [0.08, 0.48, 0.82], [-220, 40, 210]);
  const busY = useTransform(scrollYProgress, [0.08, 0.48, 0.82], [85, -15, -110]);

  return (
    <div ref={journeyRef} className="relative min-h-[460px] sm:min-h-[520px]">
      <div className="absolute inset-x-[8%] bottom-[8%] h-[66%] rounded-[32px] bg-[#EAF2ED]" />
      <svg className="absolute inset-x-[4%] bottom-[11%] h-[58%] w-[92%]" viewBox="0 0 700 340" fill="none" aria-hidden>
        <path d="M25 270C150 120 240 310 365 190C475 84 575 135 675 55" stroke="#176B52" strokeWidth="58" strokeLinecap="round" />
        <path d="M25 270C150 120 240 310 365 190C475 84 575 135 675 55" stroke="#B8D96B" strokeWidth="2" strokeDasharray="10 16" />
      </svg>

      {[
        { left: "13%", bottom: "25%", label: "Gate" },
        { left: "43%", bottom: "43%", label: "SUB" },
        { right: "12%", bottom: "59%", label: "Academic" }
      ].map((stop) => (
        <div
          key={stop.label}
          className="absolute z-20 flex items-center gap-2"
          style={{ left: stop.left, right: stop.right, bottom: stop.bottom }}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full border-4 border-white bg-[#176B52] shadow-[0_8px_24px_rgba(23,107,82,0.25)]">
            <MapPin className="h-4 w-4 text-white" />
          </span>
          <span className="rounded-full bg-white px-3 py-2 text-[10px] font-bold text-[#202923] shadow-card">
            {stop.label}
          </span>
        </div>
      ))}

      <motion.div
        className="absolute bottom-[20%] left-[18%] z-30 h-[150px] w-[270px] origin-bottom-left sm:h-[210px] sm:w-[380px]"
        style={{ x: busX, y: busY }}
      >
        <LandingBusScene />
      </motion.div>

      <motion.div
        className="absolute right-[2%] top-[4%] z-40 w-[150px] rotate-3 rounded-[22px] border border-[#D9E3D8] bg-white p-3 shadow-[0_24px_60px_rgba(32,41,35,0.16)] sm:w-[180px]"
        initial={{ opacity: 0, y: 10, rotate: 5 }}
        whileInView={{ opacity: 1, y: 0, rotate: 3 }}
        viewport={{ once: true }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[8px] font-bold uppercase tracking-[0.14em] text-[#647067]">Digital pass</span>
          <CheckCircle2 className="h-4 w-4 text-[#176B52]" />
        </div>
        <div className="mt-3 grid grid-cols-[1fr_44px] items-center gap-2 rounded-xl bg-[#202923] p-3 text-white">
          <div>
            <p className="text-[7px] text-white/50">Gate → SUB</p>
            <p className="mt-1 text-[10px] font-bold">Valid now</p>
          </div>
          <div className="grid aspect-square place-items-center rounded-lg bg-white">
            <QrCode className="h-7 w-7 text-[#202923]" />
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function LegacyCard() {
  return (
    <div className="flex h-full flex-col rounded-2xl bg-surface-secondary p-6 sm:p-8">
      <span className="w-fit rounded-full border border-ink/15 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
        Legacy transit
      </span>

      <div className="flex h-40 items-center justify-center sm:h-48">
        <div className="relative">
          <div className="absolute -left-6 -top-4 h-24 w-40 -rotate-6 rounded-lg border border-line bg-white" />
          <div className="relative h-24 w-44 rotate-3 rounded-lg border border-line bg-white p-3 shadow-sm">
            <div className="flex items-center justify-between text-[7px] font-semibold uppercase tracking-wide text-ink-muted">
              <span>Legacy stub</span>
              <span>#0042</span>
            </div>
            <div className="mt-3 h-1.5 w-24 rounded-full bg-surface-secondary" />
            <div className="mt-1.5 h-1.5 w-16 rounded-full bg-surface-secondary" />
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[10px] font-bold text-ink-muted">₦150</span>
              <span className="flex gap-[2px]">
                {Array.from({ length: 10 }).map((_, i) => (
                  <span key={i} className="h-4 w-[2px] bg-ink/20" />
                ))}
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="mt-6 text-lg font-semibold tracking-tight">Manual friction at every stop</p>

      <div className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-2">
        <LegacyItem
          icon={Ticket}
          title="Paper tickets"
          body="Cash queues, torn stubs, slow reconciliation."
        />
        <LegacyItem
          icon={Info}
          title="Unclear information"
          body="Riders arrive without route or boarding info."
        />
        <LegacyItem icon={Clock} title="Long queues" body="Bottlenecks at peak lecture transitions." />
        <LegacyItem
          icon={Eye}
          title="Limited visibility"
          body="Coordinators can’t see where demand builds."
        />
      </div>
    </div>
  );
}

function LegacyItem({
  icon: Icon,
  title,
  body
}: {
  icon: typeof Ticket;
  title: string;
  body: string;
}) {
  return (
    <div className="flex gap-2.5">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
      <div>
        <p className="text-xs font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">{body}</p>
      </div>
    </div>
  );
}

function SystemCard() {
  return (
    <div className="flex h-full flex-col rounded-2xl bg-ink p-6 text-white sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-full border border-white/20 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-white/60">
          ROVA system
        </span>
        <span className="flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-primary">
          <span className="h-1 w-1 rounded-full bg-primary" /> Digital ready
        </span>
      </div>

      <h3 className="mt-8 max-w-sm text-2xl font-bold leading-[1.08] tracking-tight sm:text-3xl">
        Structured digital ticketing from gate to lecture hall.
      </h3>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-white/50">
        Every ride is booked digitally, verified by a two-scan QR pass, and logged at station
        checkpoints.
      </p>

      <div className="mt-auto pt-8">
        <div className="rounded-xl border border-white/15 p-3.5">
          <div className="flex items-center justify-between text-[8px] font-semibold uppercase tracking-wide text-white/60">
            <span>Active route</span>
            <span>Fare</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              Campus Gate <ArrowRight className="h-3.5 w-3.5 text-white/60" /> Academic Area
            </span>
            <span className="text-sm font-semibold">₦150</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-3">
            <PassMeta label="Boarding" value="QR Scan 01" />
            <PassMeta label="Drop-off" value="QR Scan 02" />
            <PassMeta label="Receipt" value="Instant" />
          </div>
        </div>
      </div>
    </div>
  );
}

function PassMeta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[7px] font-semibold uppercase tracking-wide text-white/30">{label}</p>
      <p className="mt-0.5 text-[10px] font-medium text-white/70">{value}</p>
    </div>
  );
}

/* ------------------------------- Ticketing ------------------------------- */

function TicketingSection() {
  return (
    <section id="tickets" className="scroll-mt-20 bg-[#0F3D2F] text-white">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-24 xl:px-12">
        <Reveal>
          <div className="grid gap-6 lg:grid-cols-[1fr_0.55fr] lg:items-end">
            <h2 className="max-w-[720px] text-[clamp(3rem,7vw,6rem)] font-bold leading-[0.92] tracking-[-0.06em]">
              One ticket.
              <span className="block text-[#B8D96B]">Every ride.</span>
            </h2>
            <p className="max-w-sm text-base leading-relaxed text-white/58 lg:pb-2">
              Book, scan and board. The whole journey lives in one simple pass.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.1} className="mt-14">
          <TicketJourney />
        </Reveal>
      </div>
    </section>
  );
}

function TicketJourney() {
  const steps = [
    { icon: CreditCard, label: "Pay", detail: "Wallet or card" },
    { icon: QrCode, label: "Receive", detail: "Instant QR pass" },
    { icon: ScanLine, label: "Board", detail: "Scan at the door" },
    { icon: CheckCircle2, label: "Arrive", detail: "Scan at drop-off" }
  ];
  return (
    <div className="relative overflow-hidden rounded-[28px] border border-white/10 bg-white/[0.035] p-5 sm:p-8 lg:p-10">
      <div className="relative grid gap-8 lg:grid-cols-[0.72fr_1.28fr] lg:items-center">
        <div>
          <div className="relative grid grid-cols-4 gap-2">
            <div className="absolute left-[12%] right-[12%] top-7 h-px bg-white/15" />
            <motion.div
              className="absolute left-[12%] top-7 h-px origin-left bg-[#B8D96B]"
              initial={{ width: "0%" }}
              whileInView={{ width: "76%" }}
              viewport={{ once: true }}
              transition={{ duration: 1.2, ease: "easeOut" }}
            />
            {steps.map((step, index) => {
              const Icon = step.icon;
              return (
                <motion.div
                  key={step.label}
                  className="relative z-10 text-center"
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.08 }}
                >
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-[#125640] shadow-[0_12px_30px_rgba(0,0,0,0.22)]">
                    <Icon className="h-5 w-5 text-[#B8D96B]" />
                  </div>
                  <p className="mt-4 text-sm font-bold">{step.label}</p>
                  <p className="mt-1 hidden text-[10px] text-white/42 sm:block">{step.detail}</p>
                </motion.div>
              );
            })}
          </div>
        </div>

        <motion.div
          className="mx-auto w-full max-w-[530px] overflow-hidden rounded-[20px] bg-[#F4F2E9] text-[#202923] shadow-[0_28px_70px_rgba(0,0,0,0.32)]"
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex items-center justify-between border-b border-[#D9E3D8] px-5 py-4">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#176B52] text-white">
                <Bus className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em]">ROVA</p>
                <p className="mt-0.5 text-[8px] text-[#647067]">Digital transport ticket</p>
              </div>
            </div>
            <span className="flex items-center gap-1.5 rounded-full bg-[#E8F5EC] px-2.5 py-1 text-[8px] font-bold uppercase text-[#16804A]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#16804A]" /> Valid
            </span>
          </div>

          <div className="grid grid-cols-[1fr_112px] gap-0 sm:grid-cols-[1fr_150px]">
            <div className="p-5 sm:p-6">
              <p className="text-[8px] font-bold uppercase tracking-[0.16em] text-[#647067]">Campus shuttle · Service 04</p>
              <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div>
                  <p className="text-[8px] text-[#647067]">FROM</p>
                  <p className="mt-1 text-base font-bold sm:text-xl">Campus Gate</p>
                </div>
                <ArrowRight className="h-5 w-5 text-[#176B52]" />
                <div className="text-right">
                  <p className="text-[8px] text-[#647067]">TO</p>
                  <p className="mt-1 text-base font-bold sm:text-xl">SUB Hub</p>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-3 border-t border-[#D9E3D8] pt-4">
                <div>
                  <p className="text-[7px] font-bold uppercase tracking-wide text-[#647067]">Date</p>
                  <p className="mt-1 text-[10px] font-bold">12 Dec 2026</p>
                </div>
                <div className="border-x border-[#D9E3D8] pl-3">
                  <p className="text-[7px] font-bold uppercase tracking-wide text-[#647067]">Time</p>
                  <p className="mt-1 text-[10px] font-bold">14:05</p>
                </div>
                <div className="pl-3">
                  <p className="text-[7px] font-bold uppercase tracking-wide text-[#647067]">Seat</p>
                  <p className="mt-1 text-[10px] font-bold">04</p>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-dashed border-[#D9E3D8] pt-4">
                <div>
                  <p className="text-[7px] font-bold uppercase tracking-wide text-[#647067]">Passenger</p>
                  <p className="mt-1 text-[10px] font-bold">ROVA Student</p>
                </div>
                <p className="text-lg font-bold text-[#176B52]">₦150</p>
              </div>
            </div>

            <div className="flex flex-col items-center justify-between border-l border-dashed border-[#D9E3D8] px-3 py-5">
              <div className="w-[82px] rounded-xl border border-[#D9E3D8] bg-white p-2 sm:w-[108px]">
                <QrPreview />
              </div>
              <p className="-rotate-90 whitespace-nowrap text-[7px] font-bold tracking-[0.2em] text-[#647067]">ROVA-2026-9841</p>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

function TicketStages() {
  const [open, setOpen] = useState(0);

  return (
    <div className="space-y-1">
      {TICKET_STAGES.map((stage, i) => {
        const active = open === i;
        const StageIcon = [Ticket, QrCode, ScanLine, CheckCircle2][i];
        return (
          <div
            key={stage.title}
            className={cn(
              "rounded-xl transition-[border-color,background-color,box-shadow] duration-300",
              active ? "border border-ink bg-white shadow-sm" : "border border-transparent"
            )}
          >
            <button
              onClick={() => setOpen(i)}
              aria-expanded={active}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface-muted"
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold transition-colors",
                  active ? "bg-ink text-white" : "font-mono text-ink-muted"
                )}
              >
                {active ? <StageIcon className="h-3.5 w-3.5" /> : `0${i + 1}`}
              </span>
              <span className="flex-1 text-sm font-semibold">{stage.title}</span>
              <ChevronRight
                className={cn(
                  "h-4 w-4 text-ink-muted transition-transform duration-300",
                  active && "rotate-90"
                )}
              />
            </button>
            <AnimatePresence initial={false}>
              {active && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: "easeOut" }}
                  className="overflow-hidden"
                >
                  <p className="px-3 pb-4 pl-[52px] text-sm leading-relaxed text-ink-muted">
                    {stage.body}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

function PhonePass() {
  return (
    <div className="w-[230px] rounded-[2.2rem] border-[6px] border-ink bg-ink p-1.5 shadow-2xl sm:w-[250px]">
      <div className="rounded-[1.6rem] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[8px] font-bold uppercase tracking-[0.14em] text-ink">
            ROVA Pass
          </span>
          <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[6px] font-bold uppercase tracking-wide text-primary">
            Payment confirmed
          </span>
        </div>

        <div className="mt-3 rounded-lg bg-surface-secondary p-2">
          <div className="flex items-center justify-between text-[6px] font-semibold uppercase tracking-wide text-ink-muted">
            <span>Corridor</span>
            <span>Fare</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[9px] font-bold text-ink">
              Campus Gate <ArrowRight className="h-2.5 w-2.5 text-ink-muted" /> SUB
            </span>
            <span className="text-[11px] font-bold text-ink">₦150</span>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-line p-3">
          <QrPreview />
        </div>

        <p className="mt-2 text-center font-mono text-[7px] tracking-wide text-ink-muted">
          PASS ID: ROVA-2026-9841
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-2">
          <div>
            <p className="text-[6px] font-semibold uppercase tracking-wide text-ink-muted">
              Payment
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[7px] font-semibold text-ink">
              <CreditCard className="h-2.5 w-2.5" /> Pass · Wallet
            </p>
          </div>
          <div>
            <p className="text-[6px] font-semibold uppercase tracking-wide text-ink-muted">
              Valid for
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[7px] font-semibold text-primary">
              <CheckCircle2 className="h-2.5 w-2.5" /> Ready for boarding
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function QrPreview() {
  return (
    <div
      className="grid gap-[2px] rounded-lg bg-white"
      style={{ gridTemplateColumns: `repeat(${QR_SIZE}, minmax(0, 1fr))` }}
    >
      {QR_CELLS.map((on, i) => (
        <span
          key={i}
          className={on ? "bg-ink" : "bg-transparent"}
          style={{ aspectRatio: "1 / 1" }}
        />
      ))}
    </div>
  );
}

/* --------------------------------- Fleet --------------------------------- */

function MiniBusGraphic({ moving = false }: { moving?: boolean }) {
  return (
    <div
      className={cn(
        "relative h-[52px] w-[78px] shrink-0 rounded-[12px] border-[3px] border-white bg-[#F4F2E9] shadow-[0_10px_24px_rgba(0,0,0,0.28)]",
        moving && "h-[58px] w-[92px]"
      )}
      aria-hidden
    >
      <div className="absolute left-[9px] right-[9px] top-[7px] grid h-[20px] grid-cols-3 gap-[3px] rounded-[5px] bg-[#202923] p-[3px]">
        <span className="rounded-[2px] bg-[#B8D96B]/75" />
        <span className="rounded-[2px] bg-[#B8D96B]/75" />
        <span className="rounded-[2px] bg-[#B8D96B]/75" />
      </div>
      <span className="absolute bottom-[8px] left-[8px] h-[6px] w-[15px] rounded-sm bg-[#176B52]" />
      <span className="absolute bottom-[8px] right-[8px] h-[6px] w-[15px] rounded-sm bg-[#176B52]" />
      <span className="absolute bottom-[-7px] left-[12px] h-[13px] w-[13px] rounded-full border-[3px] border-[#202923] bg-[#647067]" />
      <span className="absolute bottom-[-7px] right-[12px] h-[13px] w-[13px] rounded-full border-[3px] border-[#202923] bg-[#647067]" />
    </div>
  );
}

function FleetSection() {
  return (
    <section id="fleet" className="scroll-mt-20 overflow-hidden bg-[#F4F2E9]">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-24 xl:px-12">
        <Reveal>
          <div className="grid gap-6 lg:grid-cols-[1fr_0.5fr] lg:items-end">
            <h2 className="max-w-[700px] text-[clamp(3rem,7vw,6rem)] font-bold leading-[0.92] tracking-[-0.06em] text-[#202923]">
              Every stop,
              <span className="block text-[#176B52]">connected.</span>
            </h2>
            <p className="max-w-sm text-base leading-relaxed text-[#647067] lg:pb-2">
              Live demand helps the campus network move together.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="mt-12">
          <FleetConsole />
        </Reveal>
      </div>
    </section>
  );
}

function FleetConsole() {
  return (
    <div className="relative min-h-[520px] overflow-hidden rounded-[30px] bg-[#202923] p-5 text-white shadow-[0_30px_80px_rgba(32,41,35,0.16)] sm:min-h-[580px] sm:p-8">
      <div className="relative z-20 flex items-center justify-between">
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-2 text-[9px] font-bold uppercase tracking-[0.16em] text-white/60">
          Campus network
        </span>
        <span className="flex items-center gap-2 rounded-full bg-[#176B52] px-3 py-2 text-[9px] font-bold">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> Live
        </span>
      </div>

      <svg className="absolute inset-x-5 bottom-5 h-[78%] w-[calc(100%-40px)] sm:inset-x-8 sm:w-[calc(100%-64px)]" viewBox="0 0 900 500" fill="none" aria-hidden>
        <path d="M50 390C165 260 230 420 360 300C480 188 600 270 850 105" stroke="#176B52" strokeWidth="42" strokeLinecap="round" />
        <path d="M50 390C165 260 230 420 360 300C480 188 600 270 850 105" stroke="#B8D96B" strokeWidth="2" strokeDasharray="12 18" />
      </svg>

      {[
        { left: "10%", bottom: "23%", name: "Campus Gate", riders: "38 riders" },
        { left: "36%", bottom: "38%", name: "SUB Hub", riders: "19 riders" },
        { left: "61%", bottom: "48%", name: "Academic", riders: "14 riders" },
        { right: "8%", bottom: "68%", name: "Angola Hall", riders: "27 riders" }
      ].map((station, index) => (
        <motion.div
          key={station.name}
          className="absolute z-30"
          style={{ left: station.left, right: station.right, bottom: station.bottom }}
        >
          <div className="flex items-center gap-2">
            <MiniBusGraphic />
            <div className="hidden rounded-xl border border-white/10 bg-[#202923]/95 px-3 py-2 shadow-xl sm:block">
              <p className="text-[10px] font-bold">{station.name}</p>
              <p className="mt-0.5 text-[8px] text-white/60">{station.riders}</p>
            </div>
          </div>
        </motion.div>
      ))}

      <motion.div
        className="absolute bottom-[29%] left-[18%] z-40"
        initial={{ x: -20, y: 20, opacity: 0 }}
        whileInView={{ x: [0, 210, 420], y: [0, -55, -115], opacity: 1 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: 2.8, ease: [0.45, 0, 0.55, 1] }}
      >
        <div className="origin-bottom-left scale-[2.15] sm:scale-[2.45]">
          <MiniBusGraphic />
        </div>
      </motion.div>
    </div>
  );
}

/* ------------------------------ How it works ----------------------------- */

function CommunityQueueSection() {
  return (
    <section className="scroll-mt-20 overflow-hidden bg-[#F4F2E9]">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-24 xl:px-12">
        <Reveal>
          <div className="relative isolate min-h-[610px] overflow-hidden rounded-[30px] bg-[#202923] px-6 py-10 text-white sm:px-10 lg:min-h-[520px] lg:px-12 lg:py-12">
            <div className="absolute right-[-90px] top-[-150px] h-[340px] w-[340px] rounded-full border-[48px] border-[#B8D96B]/10" />

            <div className="relative grid h-full gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:items-center">
              <div className="relative z-20">
                <h2 className="max-w-[540px] text-[clamp(3rem,6vw,5.5rem)] font-bold leading-[0.92] tracking-[-0.06em]">
                  Your update can
                  <span className="block text-[#B8D96B]">move the next bus.</span>
                </h2>
                <p className="mt-6 max-w-[470px] text-base leading-relaxed text-white/58">
                  At the station? Help other students know what's happening. Report queue conditions,
                  share station activity and contribute to smarter campus transport decisions.
                </p>

                <Link
                  href="/app/stations"
                  className="group mt-8 inline-flex h-14 w-full items-center justify-between rounded-full bg-[#176B52] px-5 text-[15px] font-bold text-white shadow-sm transition-transform hover:-translate-y-0.5 sm:w-[285px]"
                >
                  Help Report Queue Activity
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#176B52]">
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
                <p className="mt-4 flex items-center gap-2 text-[11px] font-medium text-white/42">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#B8D96B]" />
                  Every report helps. No background location tracking required.
                </p>
              </div>

              <CommunityQueueVisual />
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function CommunityQueueVisual() {
  return (
    <div className="relative min-h-[390px] lg:min-h-[430px]">
      <svg className="absolute inset-x-0 bottom-[38px] h-[56%] w-full" viewBox="0 0 650 280" fill="none" aria-hidden>
        <path d="M-20 230C120 100 220 250 330 150C440 52 540 85 680 20" stroke="#176B52" strokeWidth="54" strokeLinecap="round" />
        <path d="M-20 230C120 100 220 250 330 150C440 52 540 85 680 20" stroke="#B8D96B" strokeWidth="2" strokeDasharray="10 14" />
      </svg>

      <motion.div
        className="absolute bottom-[42px] left-[3%] z-10 h-[145px] w-[270px] sm:h-[170px] sm:w-[320px] lg:left-[8%]"
        initial={{ x: -30, opacity: 0 }}
        whileInView={{ x: 0, opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
      >
        <MiniBusGraphic moving />
      </motion.div>

      {[0, 1, 2].map((person) => (
        <div
          key={person}
          className="absolute z-20"
          style={{ left: `${48 + person * 10}%`, bottom: `${72 + person * 5}px` }}
        >
          <div className="relative h-[72px] w-[38px]">
            <span className="absolute left-1/2 top-0 h-7 w-7 -translate-x-1/2 rounded-full bg-[#E4EFD0]" />
            <span className="absolute bottom-0 left-1/2 h-[50px] w-[28px] -translate-x-1/2 rounded-t-[14px] bg-[#176B52]" />
            <span className="absolute bottom-0 left-0 h-3 w-9 rounded-full bg-[#B8D96B]/35" />
          </div>
        </div>
      ))}

      <motion.div
        className="absolute right-0 top-[10px] z-30 w-[210px] rounded-[20px] border border-white/10 bg-white p-4 text-[#202923] shadow-[0_24px_60px_rgba(0,0,0,0.28)] sm:right-[4%] sm:w-[250px] lg:top-[20px]"
        initial={{ opacity: 0, y: 14, rotate: 2 }}
        whileInView={{ opacity: 1, y: 0, rotate: -1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.55, ease: "easeOut" }}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[8px] font-bold uppercase tracking-[0.14em] text-[#647067]">Campus station</p>
            <p className="mt-1 text-sm font-bold">SUB Hub</p>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EAF2ED] text-[#176B52]">
            <MapPin className="h-4 w-4" />
          </span>
        </div>

        <div className="mt-4 rounded-[14px] border border-[#A9650B]/20 bg-[#FFF3D9] p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#8A5209]">Queue condition</p>
              <p className="mt-1 text-[13px] font-bold text-[#7A4A08]">Moderate</p>
            </div>
            <div className="flex items-end gap-1">
              {[12, 18, 24, 16].map((height, index) => (
                <span
                  key={height}
                  className={cn("w-1.5 rounded-full", index === 2 ? "bg-[#A9650B]" : "bg-[#F5DFAE]")}
                  style={{ height }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 border-t border-[#D9E3D8] pt-3">
          <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#647067]">Recent activity</p>
          <div className="mt-2 flex items-center gap-2 text-[10px] font-semibold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#E8F5EC] text-[#16804A]">
              <CheckCircle2 className="h-3 w-3" />
            </span>
            3 reports in the last 10 min
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/* ------------------------------- Queue card ------------------------------ */

function QueueCardSection() {
  return (
    <section id="queue-card" className="scroll-mt-20 bg-white">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:px-10 lg:py-24 xl:px-12">
        <Reveal>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#D9E3D8] bg-[#EAF2ED] px-3 py-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">
            <Share2 className="h-3 w-3" /> Queue card
          </span>
          <h2 className="mt-5 max-w-[560px] text-[clamp(2.9rem,6vw,5.4rem)] font-bold leading-[0.92] tracking-[-0.06em] text-[#202923]">
            Your wait,
            <span className="block text-[#176B52]">wrapped.</span>
          </h2>
          <p className="mt-6 max-w-md text-base leading-relaxed text-[#647067]">
            Every queue you join turns into a card: minutes in line, how the queue feels, and a photo
            if you want one. Keep it, or share it when the wait is finally over.
          </p>
          <ul className="mt-7 grid max-w-md gap-3">
            {[
              "Minutes in line, counted live for this session",
              "Queue nature at a glance - calm, building or critical",
              "Add a photo from your phone",
              "Export as an image and share it anywhere"
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-[#202923]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#176B52]" /> {item}
              </li>
            ))}
          </ul>
          <Link href="/register" className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-[#176B52] px-6 text-sm font-bold text-white">
            Make your first card <ArrowRight className="h-4 w-4" />
          </Link>
        </Reveal>

        <Reveal delay={0.1} className="flex justify-center">
          <QueueCardPreview />
        </Reveal>
      </div>
    </section>
  );
}

function QueueCardPreview() {
  return (
    <div className="relative w-full max-w-[380px]">
      <div className="absolute inset-x-8 top-8 h-full rounded-[26px] border border-[#D9E3D8] bg-[#EAF2ED]" aria-hidden />
      <motion.div
        initial={{ opacity: 0, y: 18, rotate: -5 }}
        whileInView={{ opacity: 1, y: 0, rotate: -2 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-[26px] bg-[#176B52] p-6 text-white shadow-[0_30px_80px_rgba(23,107,82,0.28)]"
      >
        <div className="absolute -right-14 -top-14 h-40 w-40 rounded-full border-[28px] border-[#B8D96B]/20" aria-hidden />
        <div className="relative flex items-center justify-between">
          <span className="text-sm font-bold tracking-tight">ROVA</span>
          <span className="text-[8px] font-bold uppercase tracking-[0.18em] text-white/60">Bus station queue</span>
        </div>
        <p className="relative mt-6 text-lg font-bold">Main Gate</p>
        <p className="relative mt-4 text-[64px] font-bold leading-none tracking-[-0.05em] tabular-nums">14</p>
        <p className="relative text-[10px] font-bold uppercase tracking-[0.18em] text-[#B8D96B]">Minutes in line</p>
        <div className="relative mt-4 flex flex-wrap gap-2">
          <span className="rounded-full bg-white/10 px-3 py-1.5 text-[9px] font-semibold text-[#E4EFD0]">Position #12 of ~28</span>
          <span className="rounded-full bg-white/10 px-3 py-1.5 text-[9px] font-semibold text-[#E4EFD0]">Steady line</span>
        </div>
        <div className="relative mt-5 grid h-32 place-items-center rounded-[16px] bg-[#125640]">
          <Bus className="h-8 w-8 text-[#B8D96B]/60" />
        </div>
        <div className="relative mt-4 flex items-center justify-between text-[8px] text-white/50">
          <span>rova · campus mobility</span>
          <span>12 Dec 2026</span>
        </div>
      </motion.div>
    </div>
  );
}

function HowItWorksSection() {
  return (
    <section id="how" className="scroll-mt-20 bg-white">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-24 xl:px-12">
        <Reveal>
          <h2 className="max-w-[760px] text-[clamp(3rem,7vw,6rem)] font-bold leading-[0.92] tracking-[-0.06em] text-[#202923]">
            Your journey,
            <span className="text-[#176B52]"> simplified.</span>
          </h2>
        </Reveal>

        <div className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: UserPlus, index: "01", title: "Create", body: "Open your account", tone: "bg-[#EAF2ED] text-[#176B52]" },
            { icon: CreditCard, index: "02", title: "Book", body: "Choose your route", tone: "bg-[#202923] text-white" },
            { icon: ScanLine, index: "03", title: "Board", body: "Scan once", tone: "bg-[#176B52] text-white" },
            { icon: CheckCircle2, index: "04", title: "Arrive", body: "Scan to complete", tone: "bg-[#EAF2ED] text-[#202923]" }
          ].map((card, index) => (
            <Reveal key={card.title} delay={index * 0.07}>
              <HowCard {...card} />
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowCard({
  icon: Icon,
  index,
  title,
  body,
  tone
}: {
  icon: typeof MapPin;
  index: string;
  title: string;
  body: string;
  tone: string;
}) {
  return (
    <motion.div
      className={cn("group relative min-h-[280px] overflow-hidden rounded-[24px] p-6", tone)}
      whileHover={{ y: -6 }}
      transition={{ duration: 0.25 }}
    >
      <span className="text-[10px] font-bold uppercase tracking-[0.16em] opacity-55">{index}</span>
      <motion.div
        className="absolute right-[-24px] top-[72px] flex h-32 w-32 items-center justify-center rounded-full border border-current opacity-10"
        initial={{ scale: 0.92 }}
        whileInView={{ scale: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      >
        <Icon className="h-12 w-12" />
      </motion.div>
      <div className="absolute bottom-6 left-6 right-6">
        <p className="text-[clamp(2rem,4vw,3rem)] font-bold leading-none tracking-[-0.04em]">{title}</p>
        <p className="mt-3 text-sm font-medium opacity-65">{body}</p>
      </div>
    </motion.div>
  );
}

/* -------------------------------- Footer --------------------------------- */

function SiteFooter() {
  return (
    <footer className="overflow-hidden bg-[#0F3D2F] text-white">
      <div className="mx-auto max-w-7xl px-5 pb-8 pt-16 sm:px-8 lg:px-10 lg:pt-20 xl:px-12">
        <div className="relative overflow-hidden rounded-[30px] bg-[#176B52] px-6 py-10 sm:px-10 sm:py-12 lg:px-12">
          <div className="absolute -right-24 -top-28 h-72 w-72 rounded-full border-[46px] border-white/[0.08]" />
          <svg className="absolute bottom-0 right-0 h-[70%] w-[48%] opacity-30" viewBox="0 0 500 220" fill="none" aria-hidden>
            <path d="M-20 190C90 95 175 210 290 120C365 60 430 78 520 22" stroke="white" strokeWidth="3" strokeDasharray="8 12" />
          </svg>
          <div className="relative flex flex-col items-start justify-between gap-8 md:flex-row md:items-end">
            <div>
              <h2 className="mt-4 max-w-[670px] text-[clamp(2.8rem,7vw,5.8rem)] font-bold leading-[0.92] tracking-[-0.06em]">
                Move across campus,
                <span className="block text-[#E4EFD0]">without the wait.</span>
              </h2>
            </div>
          <Link
            href="/register"
            className="group flex h-14 w-full shrink-0 items-center justify-between rounded-full bg-white px-5 text-[15px] font-bold text-[#202923] transition-transform hover:-translate-y-0.5 focus-ring sm:w-[220px]"
          >
            Get Started
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#176B52] text-white">
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
          </div>
        </div>

        <div className="mt-12 grid gap-10 border-b border-white/10 pb-12 md:grid-cols-[1.8fr_1fr_1fr_1fr_1fr] md:gap-8 lg:mt-16 lg:pb-16">
          <div>
            <Link href="/" className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-[11px] bg-[#176B52]">
                <Bus className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <span className="text-[24px] font-bold tracking-tight">ROVA</span>
            </Link>
            <p className="mt-6 max-w-[320px] text-sm leading-relaxed text-white/60">
              Digital campus transportation for Obafemi Awolowo University.
            </p>
          </div>

          <FooterColumn
            title="PRODUCT"
            links={[
              ["Digital Tickets", "#tickets"],
              ["How It Works", "#how"],
              ["Stations", "#fleet"],
              ["For Operators", "#fleet"]
            ]}
          />
          <FooterColumn
            title="COMPANY"
            links={[
              ["About ROVA", "#challenge"],
              ["Contact", "/"],
              ["Support", "/"]
            ]}
          />
          <FooterColumn
            title="LEGAL"
            links={[
              ["Privacy Policy", "/"],
              ["Terms of Service", "/"]
            ]}
          />
          <FooterColumn
            title="ACCOUNT"
            links={[
              ["Sign In", "/login"],
              ["Get Started", "/register"]
            ]}
          />
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-white/[0.16] pt-8 text-[16px] text-white/55 sm:flex-row sm:items-center sm:justify-between lg:mt-16">
          <p>Copyright © 2026 ROVA.</p>
          <p>Designed for a better campus mobility experience.</p>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({
  title,
  links
}: {
  title: string;
  links: Array<[string, string]>;
}) {
  return (
    <nav>
      <p className="text-[13px] font-semibold tracking-[0.08em] text-white/55">{title}</p>
      <ul className="mt-5 space-y-4 text-[17px]">
        {links.map(([label, href]) => (
          <li key={label}>
            <Link href={href} className="transition-colors hover:text-primary-light">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* -------------------------------- Shared --------------------------------- */

function BigHeading({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h2
      className={cn(
        "text-[clamp(2rem,4.6vw,3.5rem)] font-bold leading-[1.02] tracking-tight",
        className
      )}
    >
      {children}
    </h2>
  );
}
