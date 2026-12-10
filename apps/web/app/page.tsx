"use client";

import {
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  MapPin,
  Route,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Ticket,
  Users
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth, roleHome } from "@/features/auth/auth-context";
import { Button, Spinner } from "@/components/ui";
import { LogoMark } from "@/components/nav";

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
      <Header />

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 lg:pb-24 lg:pt-20">
          <div className="grid items-center gap-14 lg:grid-cols-2 lg:gap-10">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-muted px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                Independent student project · Demo build
              </span>

              <h1 className="mt-5 text-[2.75rem] font-bold leading-[0.98] tracking-tight sm:text-6xl lg:text-[4.25rem]">
                Your seat,
                <br />
                in your pocket.
              </h1>

              <p className="mt-6 max-w-md text-base leading-relaxed text-ink-muted sm:text-lg">
                Digital shuttle tickets for OAU. Buy once, scan to board, scan to complete — and
                see live queue conditions before you leave.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link href="/register">
                  <Button size="lg" variant="brand" className="w-full sm:w-auto">
                    Create account <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/login">
                  <Button variant="secondary" size="lg" className="w-full sm:w-auto">
                    Log in
                  </Button>
                </Link>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Server-verified tickets
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-primary" /> Saved copies work offline
                </span>
              </div>
            </div>

            <HeroVisual />
          </div>
        </section>

        {/* Stat strip */}
        <section className="bg-ink text-white">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-8 px-5 py-10 md:grid-cols-4">
            <Stat value="01" label="digital ticket per trip" />
            <Stat value="4" label="role-based experiences" />
            <Stat value="3" label="taps to complete a ride" />
            <Stat value="0" label="paper tickets needed" />
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-16 lg:py-24">
          <SectionHeading
            eyebrow="How it works"
            title="One ticket. Three taps."
            body="Every step is enforced by the backend, so a ticket can never be boarded twice or completed before boarding."
          />

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            <Step
              number="01"
              icon={Ticket}
              title="Buy a ticket"
              body="Pick a ticket type and pay through the clearly-labelled demo checkout. A secure QR is issued server-side only after payment is verified."
            />
            <Step
              number="02"
              icon={ScanLine}
              title="Scan to board"
              body="Operators scan the QR or key in the code. The ticket flips to in-use and a second boarding scan is rejected immediately."
            />
            <Step
              number="03"
              icon={CheckCircle2}
              title="Scan to complete"
              body="A drop-off scan closes the trip and writes an audit entry, keeping every ride accounted for from gate to gate."
            />
          </div>
        </section>

        {/* Roles */}
        <section id="roles" className="border-y border-line bg-surface-muted scroll-mt-20">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:py-24">
            <SectionHeading
              eyebrow="Built for every role"
              title="Everyone who keeps campus moving."
              body="One system, four focused experiences. What a student sees is not what an operator scans or a coordinator dispatches."
            />

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <RoleCard
                icon={Ticket}
                title="Students"
                lead="Buy, show, ride."
                body="Buy tickets in seconds and check queue conditions before you head to the gate."
              />
              <RoleCard
                icon={ScanLine}
                title="Operators"
                lead="Validate in a tap."
                body="High-contrast results, a manual fallback and an audit trail for every scan."
              />
              <RoleCard
                icon={Route}
                title="Coordinators"
                lead="Move buses with confidence."
                body="Demand, explainable wait estimates and transparent transfer recommendations."
              />
              <RoleCard
                icon={LayoutDashboard}
                title="Admins"
                lead="Keep the system honest."
                body="Roles, stations, prices, fleet records and read-only audit logs in one place."
              />
            </div>
          </div>
        </section>

        {/* Live visibility */}
        <section id="live" className="scroll-mt-20 bg-ink text-white">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 lg:grid-cols-2 lg:py-24">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
                <span className="h-1.5 w-1.5 rounded-full bg-primary-light" />
                Live visibility
              </p>
              <h2 className="mt-3 max-w-md text-3xl font-bold leading-[1.05] tracking-tight sm:text-4xl lg:text-5xl">
                No guesswork. Just campus conditions.
              </h2>
              <p className="mt-4 max-w-md text-base leading-relaxed text-white/60">
                Queue reports carry an explicit source and freshness. Wait estimates are
                explainable, and transfer suggestions never move a bus on their own.
              </p>

              <ul className="mt-8 space-y-3">
                <Bullet>Manual queue reports with Recent, Aging and Stale labels</Bullet>
                <Bullet>Wait estimates that degrade honestly when data is thin</Bullet>
                <Bullet>Recommendations that always preserve donor coverage</Bullet>
                <Bullet>Every transfer approved, dispatched and completed by a human</Bullet>
              </ul>
            </div>

            <div className="space-y-3">
              <QueueTile name="Main Gate" queue="24" wait="8–12 min" freshness="Recent" />
              <QueueTile name="Fajuyi Hall" queue="11" wait="3–6 min" freshness="Aging" />
              <QueueTile name="Sports Complex" queue="—" wait="No estimate" freshness="Stale" />

              <div className="rounded-2xl border border-white/15 bg-white/5 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-primary-light" /> Recommended transfer
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-white/70">
                  Main Gate <ArrowRight className="h-3.5 w-3.5" /> Sports Complex
                </p>
                <p className="mt-1 text-xs text-white/50">
                  Advisory only · high confidence · donor keeps minimum coverage
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-3xl px-5 py-16 text-center lg:py-24">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">
            Ready when you are
          </p>
          <h2 className="mt-3 text-3xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
            Skip the paper. Ride with OAU Seat.
          </h2>
          <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-ink-muted">
            Create a student account, or jump straight in with a demonstration role.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/register">
              <Button size="lg" variant="brand" className="w-full sm:w-auto">
                Get started <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/login">
              <Button variant="secondary" size="lg" className="w-full sm:w-auto">
                Try a demo account
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

/* -------------------------------- Header -------------------------------- */

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/80 backdrop-blur safe-top">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href="/" className="flex items-center gap-2.5">
          <LogoMark />
          <span className="text-[15px] font-bold tracking-tight">OAU Seat</span>
        </Link>

        <nav className="hidden items-center gap-8 text-sm font-medium text-ink-muted md:flex">
          <a href="#how" className="transition-colors hover:text-ink">
            How it works
          </a>
          <a href="#roles" className="transition-colors hover:text-ink">
            Roles
          </a>
          <a href="#live" className="transition-colors hover:text-ink">
            Live data
          </a>
        </nav>

        <div className="flex items-center gap-1.5">
          <Link href="/login" className="hidden sm:block">
            <Button variant="ghost" size="sm">
              Log in
            </Button>
          </Link>
          <Link href="/register">
            <Button size="sm" variant="brand">
              Create account <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );
}

/* -------------------------------- Footer -------------------------------- */

function Footer() {
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto max-w-6xl px-5 py-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <LogoMark />
            <span className="text-sm font-bold tracking-tight">OAU Seat</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-muted">
            <a href="#how" className="hover:text-ink">
              How it works
            </a>
            <a href="#roles" className="hover:text-ink">
              Roles
            </a>
            <Link href="/login" className="hover:text-ink">
              Log in
            </Link>
            <Link href="/register" className="hover:text-ink">
              Create account
            </Link>
          </div>
        </div>
        <p className="mt-8 max-w-2xl text-[11px] leading-relaxed text-ink-muted">
          Independent student project. Not officially endorsed by Obafemi Awolowo University or its
          transport operators. Demonstration build — operational data is clearly labelled demo.
        </p>
      </div>
    </footer>
  );
}

/* ------------------------------ Hero visual ----------------------------- */

function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[360px] lg:max-w-none">
      <div className="rounded-[2rem] bg-ink p-4 sm:p-7">
        <div className="rounded-[1.4rem] bg-white p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-secondary">
                <Bus className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold leading-tight">Boarding pass</p>
                <p className="text-[11px] text-ink-muted">Campus shuttle · Demo</p>
              </div>
            </div>
            <span className="rounded-full bg-primary-soft px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-primary">
              Active
            </span>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <div className="flex flex-col items-center py-0.5">
              <span className="h-2 w-2 rounded-full bg-ink" />
              <span className="my-1 h-9 w-px bg-line" />
              <span className="h-2 w-2 rounded-full border-2 border-ink" />
            </div>
            <div className="space-y-3.5">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-ink-muted">From</p>
                <p className="text-sm font-semibold">Main Gate</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-ink-muted">To</p>
                <p className="text-sm font-semibold">Awolowo Hall</p>
              </div>
            </div>
            <div className="ml-auto text-right">
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">Fare</p>
              <p className="text-lg font-bold tracking-tight text-primary">₦150</p>
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-line p-4">
            <div className="mx-auto w-36">
              <QrPreview />
            </div>
            <p className="mt-3 text-center font-mono text-[11px] tracking-[0.2em] text-ink-muted">
              OAU-8F3K-21QX
            </p>
          </div>
        </div>
      </div>

      <div className="absolute -bottom-5 -left-3 hidden w-52 rounded-2xl border border-line bg-white p-3.5 shadow-card sm:block">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
            Live queue
          </p>
          <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
            Recent
          </span>
        </div>
        <p className="mt-2 text-sm font-semibold">Fajuyi Hall</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
          <Users className="h-3.5 w-3.5" /> 12 in queue · 3–6 min
        </p>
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

/* ------------------------------- Building ------------------------------- */

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <span className="mb-3 block h-1 w-6 rounded-full bg-primary" />
      <p className="text-2xl font-bold tracking-tight sm:text-3xl">{value}</p>
      <p className="mt-1 text-xs text-white/50">{label}</p>
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  body
}: {
  eyebrow: string;
  title: string;
  body: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
        {eyebrow}
      </p>
      <h2 className="mt-3 text-3xl font-bold leading-[1.05] tracking-tight sm:text-4xl lg:text-5xl">
        {title}
      </h2>
      <p className="mt-4 text-base leading-relaxed text-ink-muted">{body}</p>
    </div>
  );
}

function Step({
  number,
  icon: Icon,
  title,
  body
}: {
  number: string;
  icon: typeof Ticket;
  title: string;
  body: string;
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-white p-6">
      <div className="flex items-center justify-between">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <span className="font-mono text-sm font-semibold text-ink-muted">{number}</span>
      </div>
      <p className="mt-5 text-lg font-semibold tracking-tight">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{body}</p>
    </div>
  );
}

function RoleCard({
  icon: Icon,
  title,
  lead,
  body
}: {
  icon: typeof Ticket;
  title: string;
  lead: string;
  body: string;
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-white p-5">
      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-soft text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-muted">{title}</p>
      <p className="mt-1 text-base font-semibold tracking-tight">{lead}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{body}</p>
    </div>
  );
}

function Bullet({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-sm text-white/70">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary-light" />
      <span>{children}</span>
    </li>
  );
}

function QueueTile({
  name,
  queue,
  wait,
  freshness
}: {
  name: string;
  queue: string;
  wait: string;
  freshness: "Recent" | "Aging" | "Stale";
}) {
  const tone =
    freshness === "Recent"
      ? "bg-green-500/15 text-green-300"
      : freshness === "Aging"
        ? "bg-amber-500/15 text-amber-300"
        : "bg-red-500/15 text-red-300";
  return (
    <div className="rounded-2xl border border-white/15 bg-white/5 p-4">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <MapPin className="h-3.5 w-3.5" /> {name}
        </p>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${tone}`}>
          {freshness}
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-white/60">
        <span>{queue === "—" ? "No queue data" : `${queue} in queue`}</span>
        <span className="flex items-center gap-1">
          <Clock className="h-3 w-3" /> {wait}
        </span>
      </div>
    </div>
  );
}
