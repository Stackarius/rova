"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { Alert, Button, Card, CardBody, Input, ScreenHeader } from "@/components/ui";
import { LogoMark } from "@/components/nav";
import { ApiError } from "@/lib/api";

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", studentId: "", password: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function update(key: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await register({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        studentId: form.studentId.trim() || undefined
      });
      router.replace("/app");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create your account.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-[100dvh] bg-[#F4F2E9] lg:grid-cols-[1fr_520px]">
      <section className="relative hidden overflow-hidden bg-[#202923] p-12 text-white lg:flex lg:flex-col">
        <Link href="/" className="relative flex items-center gap-2.5">
          <LogoMark className="h-9 w-9 rounded-[11px] bg-[#176B52]" />
          <span className="text-sm font-bold">ROVA</span>
        </Link>
        <div className="relative my-auto max-w-xl">
          <h2 className="text-[64px] font-bold leading-[0.92] tracking-[-0.06em]">
            Create.<br />Book.<br /><span className="text-[#B8D96B]">Move.</span>
          </h2>
          <p className="mt-6 max-w-md text-sm leading-relaxed text-white/55">
            Digital tickets and live campus transport information in one account.
          </p>
        </div>
        <p className="relative text-xs text-white/60">Obafemi Awolowo University</p>
      </section>

      <main className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 py-7 safe-top lg:max-w-[520px] lg:justify-center lg:px-10">
        <Link href="/" className="mb-7 flex items-center gap-2.5">
          <LogoMark className="h-9 w-9 rounded-[11px] bg-[#202923]" />
          <span className="text-sm font-bold lg:hidden">ROVA</span>
        </Link>
        <h1 className="text-[32px] font-bold tracking-[-0.045em] text-[#202923]">Create account</h1>
        <p className="mt-2 text-sm text-[#647067]">Register to buy digital tickets.</p>
        <Card className="mt-6 border-[#D9E3D8] shadow-[0_18px_50px_rgba(32,41,35,0.06)]">
        <CardBody>
          <form onSubmit={onSubmit} className="space-y-4">
            <Input label="Full name" name="name" required value={form.name} onChange={update("name")} placeholder="Ada Obi" />
            <Input
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={update("email")}
              placeholder="you@example.com"
            />
            <Input
              label="Matric number"
              name="studentId"
              value={form.studentId}
              onChange={update("studentId")}
              placeholder="OAU/2021/0001 (optional)"
            />
            <Input
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={form.password}
              onChange={update("password")}
              placeholder="At least 8 characters"
              hint="Use at least 8 characters."
            />
            {error && <Alert tone="danger">{error}</Alert>}
            <button type="submit" disabled={submitting} className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#176B52] text-sm font-bold text-white disabled:bg-[#647067]">
              Create account
            </button>
          </form>
          <p className="mt-4 text-center text-sm text-ink-muted">
            Already registered?{" "}
            <Link href="/login" className="font-semibold text-ink underline">
              Log in
            </Link>
          </p>
        </CardBody>
      </Card>
      <p className="mt-4 text-center text-[11px] leading-relaxed text-ink-muted">
        Operator, coordinator and admin roles are assigned by an administrator.
      </p>
      </main>
    </div>
  );
}
