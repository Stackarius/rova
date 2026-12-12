"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth, roleHome } from "@/features/auth/auth-context";
import { Alert, Button, Card, CardBody, Input, ScreenHeader } from "@/components/ui";
import { LogoMark } from "@/components/nav";
import { ApiError } from "@/lib/api";
import { Bus, MapPin, QrCode, ShieldCheck } from "lucide-react";

const DEMO_ACCOUNTS = [
  { label: "Student", email: "student@oau-seat.demo", password: "Student123!" },
  { label: "Operator", email: "operator@oau-seat.demo", password: "Operator123!" },
  { label: "Coordinator", email: "coordinator@oau-seat.demo", password: "Coordinator123!" },
  { label: "Admin", email: "admin@oau-seat.demo", password: "Admin123!" }
];

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      const next = params.get("next");
      router.replace(next && next.startsWith("/") ? next : roleHome(user.role));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to log in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-[100dvh] bg-[#F8FAFC] lg:grid-cols-[1fr_480px]">
      <section className="relative hidden overflow-hidden bg-[#0F172A] p-12 text-white lg:flex lg:flex-col">
        <Link href="/" className="relative flex items-center gap-2.5">
          <LogoMark className="h-9 w-9 rounded-[11px] bg-[#2563EB]" />
          <span className="text-sm font-bold">OAU Seat</span>
        </Link>
        <div className="relative my-auto max-w-xl">
          <h2 className="text-[64px] font-bold leading-[0.92] tracking-[-0.06em]">
            Your campus.<br />One connected<br /><span className="text-[#60A5FA]">journey.</span>
          </h2>
          <div className="mt-10 grid max-w-lg grid-cols-3 gap-3">
            {[{ icon: QrCode, label: "Digital tickets" }, { icon: MapPin, label: "Live stations" }, { icon: ShieldCheck, label: "Secure access" }].map((item) => (
              <div key={item.label} className="rounded-[16px] border border-white/10 bg-white/[0.04] p-4">
                <item.icon className="h-5 w-5 text-[#60A5FA]" />
                <p className="mt-3 text-xs font-bold">{item.label}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-white/60">Obafemi Awolowo University</p>
      </section>

      <main className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 py-7 safe-top lg:max-w-[480px] lg:justify-center lg:px-10">
        <Link href="/" className="mb-8 flex items-center gap-2.5 lg:mb-10">
          <LogoMark className="h-9 w-9 rounded-[11px] bg-[#0F172A]" />
          <span className="text-sm font-bold lg:hidden">OAU Seat</span>
        </Link>
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.045em] text-[#0F172A]">Welcome back</h1>
          <p className="mt-2 text-sm text-[#64748B]">Log in to buy tickets and manage trips.</p>
        </div>
        <Card className="mt-7 border-[#E2E8F0] shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <CardBody className="space-y-4">
          <form onSubmit={onSubmit} className="space-y-4">
            <Input
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
            <Input
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
            {error && <Alert tone="danger">{error}</Alert>}
            <button type="submit" disabled={submitting} className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#2563EB] text-sm font-bold text-white disabled:bg-[#94A3B8]">
              Log in
            </button>
          </form>
          <p className="text-center text-sm text-ink-muted">
            New student?{" "}
            <Link href="/register" className="font-semibold text-ink underline">
              Create an account
            </Link>
          </p>
        </CardBody>
      </Card>

      <div className="mt-6">
        <p className="mb-2 text-xs font-semibold text-ink-muted">Demo accounts</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((a) => (
            <button
              key={a.email}
              type="button"
              onClick={() => {
                setEmail(a.email);
                setPassword(a.password);
                setError("");
              }}
              className="rounded-xl border border-line bg-white px-3 py-2 text-left text-xs font-medium text-ink hover:bg-surface-secondary focus-ring"
            >
              {a.label}
              <span className="mt-0.5 block truncate font-normal text-ink-muted">{a.email}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-ink-muted">
          Tap a demo account to fill the form. These are demonstration credentials only.
        </p>
      </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-ink-muted">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
