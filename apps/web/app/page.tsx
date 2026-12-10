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
  Sparkles,
  Ticket,
  UserPlus
} from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useAuth, roleHome } from "@/features/auth/auth-context";
import { Button, Spinner, cn } from "@/components/ui";
import { LogoMark } from "@/components/nav";
import { Reveal } from "@/components/motion";

const LandingBusScene = dynamic(
  () => import("@/components/transport/LandingBusScene").then((module) => module.LandingBusScene),
  { ssr: false }
);

const ScrollTravelBus = dynamic(
  () => import("@/components/transport/LandingBusScene").then((module) => module.ScrollTravelBus),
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
        <HowItWorksSection />
      </main>
      <ScrollTravelBus />
      <SiteFooter />
    </div>
  );
}

/* -------------------------------- Header -------------------------------- */

function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/85 backdrop-blur safe-top">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <LogoMark />
          <span className="text-[15px] font-bold tracking-tight">OAU Seat</span>
        </Link>

        <nav className="hidden items-center gap-7 text-sm font-medium text-ink-muted md:flex">
          <a href="#how" className="transition-colors hover:text-ink">
            How it works
          </a>
          <a href="#tickets" className="transition-colors hover:text-ink">
            Digital tickets
          </a>
          <a href="#fleet" className="transition-colors hover:text-ink">
            For operators
          </a>
          <a href="#challenge" className="transition-colors hover:text-ink">
            About
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="hidden text-sm font-medium text-ink-muted transition-colors hover:text-ink sm:block"
          >
            Sign in
          </Link>
          <Link href="/register">
            <Button size="sm" pill>
              Get started <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );
}

/* --------------------------------- Hero --------------------------------- */

function Hero() {
  return (
    <section id="hero" className="relative overflow-hidden bg-ink text-white">
      <HeroBackdrop />

      <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-12 pt-14 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-10 lg:pb-16 lg:pt-20">
        <Reveal>
          <Eyebrow dark dot label="Built for Obafemi Awolowo University" />
          <h1 className="mt-6 text-[clamp(2.3rem,9vw,4.9rem)] font-bold leading-[0.94] tracking-[-0.045em]">
            Campus
            <br />
            transportation.
            <br />
            <span className="bg-gradient-to-r from-white via-white to-white/35 bg-clip-text text-transparent">
              Reimagined.
            </span>
          </h1>
          <p className="mt-6 max-w-sm text-base leading-relaxed text-white/55 sm:text-lg">
            Buy, board and ride with one digital QR ticket.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-5">
            <Link href="/register">
              <Button variant="inverse" pill>
                Get started <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <a
              href="#how"
              className="group inline-flex items-center gap-1.5 text-sm font-semibold text-white/55 transition-colors hover:text-white"
            >
              See how it works
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </a>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
            <span className="flex items-center gap-1.5">
              <QrCode className="h-3.5 w-3.5" /> QR boarding
            </span>
            <span className="flex items-center gap-1.5">
              <ScanLine className="h-3.5 w-3.5" /> Two-scan trips
            </span>
            <span className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" /> Live queues
            </span>
          </div>
        </Reveal>

        <Reveal delay={0.12}>
          <HeroPassCard />
        </Reveal>
      </div>

      <div className="relative border-t border-white/10">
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
      </div>
    </section>
  );
}

function HeroBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="absolute -left-40 top-0 h-80 w-80 rounded-full bg-primary/20 blur-[120px]" />
      <div className="absolute -right-20 top-10 h-96 w-96 rounded-full bg-white/[0.06] blur-[110px]" />
      <svg
        className="absolute inset-x-0 top-0 h-full w-full opacity-[0.13]"
        viewBox="0 0 1200 600"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M -80 440 C 220 320, 380 520, 640 380 S 1040 200, 1280 300"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1"
          strokeDasharray="3 9"
        />
        <path
          d="M -60 220 C 200 120, 420 260, 700 160 S 1080 40, 1260 120"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1"
          strokeDasharray="3 9"
        />
        <circle cx="640" cy="380" r="4" fill="#00843D" />
        <circle cx="700" cy="160" r="3" fill="#ffffff" />
        <circle cx="220" cy="390" r="3" fill="#ffffff" />
      </svg>
    </div>
  );
}

function HeroPassCard() {
  return (
    <div className="relative mx-auto w-full max-w-[600px]">
      <div className="pointer-events-none absolute inset-x-12 top-10 h-44 rounded-full bg-primary/15 blur-[90px]" />

      <div className="absolute -left-2 top-2 z-10 w-[150px] -rotate-3 rounded-2xl border border-white/15 bg-white/[0.07] p-3 shadow-2xl backdrop-blur-xl transition-transform duration-500 hover:rotate-0 sm:-left-4 sm:top-4 sm:w-[176px]">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[8px] text-white/45">OAU-QR-842</span>
          <span className="rounded bg-primary px-1.5 py-0.5 text-[7px] font-bold uppercase tracking-wide text-white">
            Valid
          </span>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1 text-[10px] font-semibold">
              Gate <ArrowRight className="h-2.5 w-2.5 text-white/35" /> SUB
            </p>
            <p className="mt-0.5 text-[8px] text-white/40">14:05 · Seat 04</p>
          </div>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white text-ink">
            <QrCode className="h-4 w-4" />
          </span>
        </div>
      </div>

      <div className="relative rounded-[26px] border border-white/10 bg-white/[0.04] p-1.5 backdrop-blur">
        <div className="overflow-hidden rounded-[20px] bg-[#0c0c0c]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-2.5 text-[8px] font-semibold uppercase tracking-[0.18em] text-white/35">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-primary-light" /> OAU shuttle network
            </span>
            <span>Live preview</span>
          </div>

          <div id="landing-bus-model" className="relative">
            <LandingBusScene />
            <div className="absolute bottom-4 right-4 flex items-center gap-2 rounded-lg border border-white/15 bg-ink/80 px-2.5 py-1.5 backdrop-blur">
              <span className="flex h-4 w-4 items-center justify-center rounded-sm bg-white text-ink">
                <ScanLine className="h-2.5 w-2.5" />
              </span>
              <div>
                <p className="text-[8px] font-bold uppercase tracking-wide">Two-scan pass</p>
                <p className="text-[7px] text-white/45">Boarding + Drop-off</p>
              </div>
            </div>
          </div>

          <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-t border-white/[0.07] px-4 py-2.5 text-[9px] text-white/45">
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-primary-light" /> Campus Gate
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full border border-white/40" /> SUB Hub
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full border border-white/40" /> Academic Area
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-1 text-white/30">
              <ArrowRight className="h-2.5 w-2.5" /> Angola / Fajuyi
            </span>
          </div>
        </div>
      </div>

      <div className="absolute -bottom-3 left-6 z-10 flex items-center gap-2 rounded-full border border-white/15 bg-ink/90 px-3 py-1.5 text-[9px] font-semibold text-white/75 shadow-xl backdrop-blur sm:left-10">
        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[8px] text-white">
          ✓
        </span>
        Boarding confirmed
      </div>
    </div>
  );
}

function ShuttleIllustration() {
  return (
    <svg
      viewBox="0 0 600 300"
      className="w-full"
      role="img"
      aria-label="Illustration of an OAU campus shuttle"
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
      <rect x="292" y="102" width="42" height="102" rx="5" fill="#111111" stroke="#3d3d3d" />
      <line x1="313" y1="106" x2="313" y2="200" stroke="#333333" />
      <line
        x1="92"
        y1="188"
        x2="512"
        y2="188"
        stroke="#00843D"
        strokeOpacity="0.9"
        strokeWidth="2"
      />
      <rect x="502" y="198" width="18" height="10" rx="5" fill="#ffffff" />
      <rect x="82" y="198" width="8" height="12" rx="3" fill="#8a1f1f" />
      <rect x="76" y="228" width="448" height="20" rx="10" fill="#1a1a1a" />
      <text x="120" y="216" fill="#5a5a5a" fontSize="10" fontWeight="700" letterSpacing="2">
        OAU SEAT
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
    <section id="challenge" className="scroll-mt-20 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20 lg:py-24">
        <Reveal>
          <Eyebrow label="The challenge" />
          <BigHeading className="mt-4 max-w-3xl">
            Getting around campus shouldn’t be complicated.
          </BigHeading>
        </Reveal>

        <div className="mt-10 grid gap-4 lg:grid-cols-2">
          <Reveal>
            <LegacyCard />
          </Reveal>
          <Reveal delay={0.1}>
            <SystemCard />
          </Reveal>
        </div>
      </div>
    </section>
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
          OAU Seat system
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
          <div className="flex items-center justify-between text-[8px] font-semibold uppercase tracking-wide text-white/35">
            <span>Active route</span>
            <span>Fare</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              Campus Gate <ArrowRight className="h-3.5 w-3.5 text-white/35" /> Academic Area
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
    <section id="tickets" className="scroll-mt-20 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20 lg:py-24">
        <Reveal>
          <Eyebrow label="Digital ticketing" />
          <BigHeading className="mt-4 max-w-xl">One ticket. Two scans. Zero paper.</BigHeading>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
            One QR pass, from payment to drop-off.
          </p>
        </Reveal>

        <div className="mt-10 grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
          <Reveal>
            <TicketStages />
          </Reveal>
          <Reveal delay={0.1} className="flex justify-center">
            <PhonePass />
          </Reveal>
        </div>
      </div>
    </section>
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
              "rounded-xl transition-all duration-300",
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
            OAU Seat Pass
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
          PASS ID: OAU-2026-9841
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

function FleetSection() {
  return (
    <section id="fleet" className="scroll-mt-20 bg-ink text-white">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20 lg:py-24">
        <Reveal>
          <Eyebrow dark label="Fleet intelligence" />
          <div className="mt-4 grid gap-6 lg:grid-cols-[1.25fr_0.75fr] lg:items-end">
            <BigHeading className="max-w-xl text-white">
              More visibility.
              <br />
              Better movement.
            </BigHeading>
            <p className="max-w-md text-sm leading-relaxed text-white/50 sm:text-base">
              Boarding and drop-off telemetry gives coordinators clear demand visibility, with every
              deployment decision kept in human hands.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <FleetConsole />
        </Reveal>

        <p className="mt-3 text-[10px] text-white/30">
          Illustrative interface. Shuttles, riders and stops shown are demonstration data.
        </p>
      </div>
    </section>
  );
}

function FleetConsole() {
  const reduce = useReducedMotion();
  return (
    <div className="mt-10 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span className="flex h-6 w-6 items-center justify-center rounded-md border border-white/10 bg-white/5">
            <LayoutDashboard className="h-3 w-3" />
          </span>
          OAU Fleet Operations Console
          <span className="hidden rounded-full border border-white/15 px-2 py-0.5 text-[8px] font-medium uppercase tracking-wide text-white/40 sm:inline">
            Coordinator control
          </span>
        </div>
        <span className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wide text-white/50">
          <span className="h-1.5 w-1.5 rounded-full bg-primary-light" /> 5 stations active
        </span>
      </div>

      <div className="mt-3 grid gap-2 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wide text-white/45">
            <span>Campus stations &amp; demand</span>
            <span>14 shuttles assigned</span>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {FLEET_STATIONS.map((s) => (
              <div
                key={s.name}
                className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-semibold text-white/85">{s.name}</p>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-1.5 py-0.5 text-[7px] font-bold uppercase tracking-wide",
                      s.tone === "ok"
                        ? "bg-primary/20 text-primary-light"
                        : s.tone === "warn"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-red-500/15 text-red-300"
                    )}
                  >
                    {s.state}
                  </span>
                </div>
                <p className="mt-1 text-[9px] text-white/40">{s.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-3 rounded-lg border border-white/10 p-2.5">
            <div className="flex items-center justify-between text-[8px] font-semibold uppercase tracking-wide text-white/35">
              <span>Primary corridor movement</span>
              <span>Riders / hr</span>
            </div>
            <div className="mt-2 flex items-end gap-3">
              {CORRIDORS.map((c, i) => (
                <div key={c.label} className="flex-1">
                  <div className="flex h-8 items-end">
                    <motion.span
                      className={cn(
                        "w-full origin-bottom rounded-sm",
                        i === 0 ? "bg-primary-light" : "bg-white/20"
                      )}
                      style={{ height: `${c.value}%` }}
                      initial={reduce ? false : { scaleY: 0 }}
                      whileInView={{ scaleY: 1 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.6, delay: i * 0.07, ease: "easeOut" }}
                    />
                  </div>
                  <p className="mt-1 text-center text-[8px] text-white/35">{c.label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wide text-white/45">
            <Sparkles className="h-3 w-3 text-primary-light" /> Allocation recommendations
          </p>

          <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <p className="text-xs font-semibold">Shift 1 shuttle to Campus Gate</p>
            <p className="mt-1 text-[10px] leading-relaxed text-white/45">
              34 riders queued, next shuttles from Maintenance Bay in ~12 minutes.
            </p>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[8px] uppercase tracking-wide text-white/30">
                Awaiting coordinator
              </span>
              <span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-semibold text-ink">
                Approve &amp; deploy
              </span>
            </div>
          </div>

          <div className="mt-2 rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold">Hold SUB Hub reserve</p>
              <span className="shrink-0 rounded-full bg-primary/20 px-1.5 py-0.5 text-[7px] font-bold uppercase text-primary-light">
                Optimal
              </span>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-white/45">
              Current capacity matches boarding pace.
            </p>
          </div>

          <p className="mt-3 text-[9px] leading-relaxed text-white/30">
            Coordinators review and authorize every dispatch — no automated vehicle routing.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ How it works ----------------------------- */

function HowItWorksSection() {
  return (
    <section id="how" className="scroll-mt-20 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20 lg:py-24">
        <Reveal>
          <Eyebrow label="How it works" />
          <BigHeading className="mt-4 max-w-xl">Four steps from sign-in to drop-off.</BigHeading>
        </Reveal>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Reveal>
            <HowCard
              icon={UserPlus}
              index="01"
              title="Create your account."
              body="Verify your student profile and open your transit wallet."
            />
          </Reveal>
          <Reveal delay={0.07}>
            <HowCard
              icon={CreditCard}
              index="02"
              title="Purchase your digital ticket."
              body="Pick your stops and get an instant QR pass."
            />
          </Reveal>
          <Reveal delay={0.14}>
            <HowCard
              icon={ScanLine}
              index="03"
              title="Scan and board."
              body="Show your QR at the shuttle door to board."
            />
          </Reveal>
          <Reveal delay={0.21}>
            <HowCard
              icon={CheckCircle2}
              index="04"
              title="Scan at drop-off."
              body="Scan out at drop-off to close your trip."
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function HowCard({
  icon: Icon,
  index,
  title,
  body
}: {
  icon: typeof MapPin;
  index: string;
  title: string;
  body: string;
}) {
  return (
    <div className="group flex h-full flex-col rounded-2xl bg-surface-muted p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-card">
      <span className="font-mono text-[10px] font-semibold text-ink-muted">{index}</span>
      <p className="mt-6 text-base font-semibold leading-snug tracking-tight">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{body}</p>
      <Icon className="mt-6 h-4 w-4 text-ink-muted transition-colors group-hover:text-primary" />
    </div>
  );
}

/* -------------------------------- Footer --------------------------------- */

function SiteFooter() {
  return (
    <footer className="bg-[#080812] text-white">
      <div className="mx-auto px-5 py-12 sm:px-8 lg:px-12 lg:py-14">
        <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
          <h2 className="max-w-xl text-[clamp(2.25rem,4vw,3.25rem)] font-bold leading-[1.05] tracking-[-0.04em]">
            Your next campus journey starts
            <br className="hidden sm:block" /> here.
          </h2>
          <Link
            href="/register"
            className="flex h-[76px] w-[212px] shrink-0 items-center justify-center rounded-full bg-white text-[17px] font-bold text-black transition-transform hover:scale-[1.02] focus-ring"
          >
            Get Started
          </Link>
        </div>

        <div className="mt-12 border-t border-white/[0.16]" />

        <div className="grid gap-12 pt-12 md:grid-cols-[1.8fr_1fr_1fr_1fr_1fr] md:gap-8 lg:pt-16">
          <div>
            <Link href="/" className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-[9px] border-2 border-white">
                <House className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <span className="text-[24px] font-bold tracking-tight">OAU Seat</span>
            </Link>
            <p className="mt-8 max-w-[360px] text-[18px] leading-[1.65] text-[#92929d]">
              Making campus transportation simpler,
              <br className="hidden xl:block" /> smarter and more connected.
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
              ["About OAU Seat", "#challenge"],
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

        <div className="mt-12 flex flex-col gap-4 border-t border-white/[0.16] pt-8 text-[16px] text-[#92929d] sm:flex-row sm:items-center sm:justify-between lg:mt-16">
          <p>Copyright © 2026 OAU Seat.</p>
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
      <p className="text-[13px] font-semibold tracking-[0.08em] text-[#92929d]">{title}</p>
      <ul className="mt-5 space-y-4 text-[17px]">
        {links.map(([label, href]) => (
          <li key={label}>
            <Link href={href} className="transition-colors hover:text-[#92929d]">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* -------------------------------- Shared --------------------------------- */

function Eyebrow({
  label,
  dark = false,
  dot = false,
  className
}: {
  label: string;
  dark?: boolean;
  dot?: boolean;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em]",
        dark ? "text-white/45" : "text-ink-muted",
        className
      )}
    >
      {dot && (
        <span className={cn("h-1.5 w-1.5 rounded-full", dark ? "bg-primary-light" : "bg-primary")} />
      )}
      {label}
    </p>
  );
}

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
