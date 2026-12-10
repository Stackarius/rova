"use client";

import {
  Bell,
  ChevronRight,
  FileText,
  HelpCircle,
  Lock,
  LogOut,
  Shield,
  Ticket as TicketIcon,
  User
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { Alert, Button } from "@/components/ui";
import { Reveal } from "@/components/motion";

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [notice, setNotice] = useState("");

  if (!user) return null;

  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const pending = (label: string) =>
    setNotice(`${label} isn’t available in this demo build yet.`);

  return (
    <div className="space-y-5 lg:space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">
            <span className="lg:hidden">Profile</span>
            <span className="hidden lg:inline">Profile &amp; Settings</span>
          </h1>
          <p className="mt-1 hidden text-sm text-ink-muted lg:block">
            Manage your OAU Seat account, security, and preferences.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/app/tickets" className="hidden lg:block">
            <Button variant="secondary" pill>
              Ticket History
            </Button>
          </Link>
          <Button
            variant="secondary"
            pill
            className="text-[11px] uppercase tracking-wide lg:hidden"
            onClick={() => pending("Edit profile")}
          >
            Edit Profile
          </Button>
        </div>
      </div>

      {notice && (
        <Alert tone="neutral">
          {notice}{" "}
          <button onClick={() => setNotice("")} className="font-semibold underline">
            Dismiss
          </button>
        </Alert>
      )}

      <Reveal className="flex items-center gap-4 lg:rounded-2xl lg:border lg:border-line lg:bg-white lg:p-6">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-ink text-xl font-bold text-white lg:h-24 lg:w-24 lg:text-2xl">
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-2xl font-bold tracking-tight lg:text-3xl">{user.name}</p>
            <span className="rounded bg-primary px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-white">
              Student
            </span>
          </div>
          <p className="mt-1 truncate text-sm text-ink-muted">
            {user.email}
            {user.studentId ? ` • ${user.studentId}` : ""}
          </p>
        </div>
        <Button pill className="hidden lg:inline-flex" onClick={() => pending("Edit profile")}>
          Edit Profile
        </Button>
      </Reveal>

      <Reveal delay={0.05} className="lg:hidden">
        <Link
          href="/app/tickets"
          className="group flex items-center gap-4 rounded-2xl bg-surface-secondary p-5 transition-colors hover:bg-line/60"
        >
          <TicketIcon className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold">Ticket history</p>
            <p className="text-sm text-ink-muted">Past trips &amp; wallet receipts</p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
      </Reveal>

      <Reveal delay={0.1}>
        <SettingsGroup title="Account & Security">
        <SettingRow
          icon={User}
          label="Personal information"
          onClick={() => pending("Personal information")}
        />
        <SettingRow
          icon={Lock}
          label="Change password"
          onClick={() => pending("Change password")}
        />
        <SettingRow
          icon={Bell}
          label="Notification preferences"
          onClick={() => pending("Notification preferences")}
          right={
            <span className="hidden rounded-full bg-ink px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-white lg:inline-block">
              Enabled
            </span>
          }
        />
        </SettingsGroup>
      </Reveal>

      <Reveal delay={0.15}>
        <SettingsGroup title="Support & Legal">
        <SettingRow
          icon={HelpCircle}
          label="Help and support"
          onClick={() => pending("Help and support")}
        />
        <SettingRow
          icon={Shield}
          label="Privacy policy"
          onClick={() => pending("Privacy policy")}
        />
        <SettingRow
          icon={FileText}
          label="Terms of service"
          onClick={() => pending("Terms of service")}
        />
        </SettingsGroup>
      </Reveal>

      <Reveal delay={0.2}>
        <Button
          variant="dangerOutline"
          pill
          className="w-full lg:w-auto"
          onClick={() => {
            logout();
            router.replace("/login");
          }}
        >
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </Reveal>
    </div>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted lg:hidden">
        {title}
      </p>
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="hidden border-b border-line bg-surface-muted px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-muted lg:block">
          {title}
        </div>
        <div className="divide-y divide-line">{children}</div>
      </div>
    </div>
  );
}

function SettingRow({
  icon: Icon,
  label,
  right,
  onClick
}: {
  icon: typeof User;
  label: string;
  right?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-muted focus-ring"
    >
      <Icon className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-ink" />
      <span className="flex-1 text-sm font-medium">{label}</span>
      {right}
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}
