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
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 py-8 safe-top">
      <div className="mb-8 flex items-center gap-2.5">
        <LogoMark />
        <span className="text-sm font-bold tracking-tight">OAU Seat</span>
      </div>
      <ScreenHeader title="Create account" subtitle="Students can register to buy digital tickets." />
      <Card>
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
            <Button type="submit" fullWidth size="lg" loading={submitting}>
              Create account
            </Button>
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
    </div>
  );
}
