"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth, roleHome } from "@/features/auth/auth-context";
import { Alert, Button, Card, CardBody, Input, ScreenHeader } from "@/components/ui";
import { LogoMark } from "@/components/nav";
import { ApiError } from "@/lib/api";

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
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 py-8 safe-top">
      <div className="mb-8 flex items-center gap-2.5">
        <LogoMark />
        <span className="text-sm font-bold tracking-tight">OAU Seat</span>
      </div>
      <ScreenHeader title="Welcome back" subtitle="Log in to buy tickets and manage trips." />
      <Card>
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
            <Button type="submit" fullWidth size="lg" loading={submitting}>
              Log in
            </Button>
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
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
          Demo accounts
        </p>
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
