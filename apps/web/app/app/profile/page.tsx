"use client";

import { Bell, ChevronRight, FileText, HelpCircle, Lock, LogOut, Shield, Ticket, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { Alert } from "@/components/ui";

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [notice, setNotice] = useState("");
  if (!user) return null;

  const initials = user.name.split(" ").map((name) => name[0]).slice(0, 2).join("").toUpperCase();
  const pending = (label: string) => setNotice(`${label} isn’t available in this demo build yet.`);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#0F172A]">Profile & settings</h1>
      </div>

      {notice && (
        <Alert tone="neutral">
          {notice} <button onClick={() => setNotice("")} className="font-semibold underline">Dismiss</button>
        </Alert>
      )}

      <div className="overflow-hidden rounded-[22px] bg-[#0F172A] p-5 text-white">
        <div className="flex items-center gap-4">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[18px] bg-[#2563EB] text-lg font-bold">{initials}</span>
          <div className="min-w-0">
            <p className="truncate text-lg font-bold">{user.name}</p>
            <p className="mt-1 truncate text-xs text-white/45">{user.email}</p>
            {user.studentId && <p className="mt-1 text-[10px] font-bold text-[#60A5FA]">{user.studentId}</p>}
          </div>
        </div>
        <button
          onClick={() => pending("Edit profile")}
          className="mt-5 flex h-11 w-full items-center justify-between rounded-full bg-white px-4 text-sm font-bold text-[#0F172A]"
        >
          Edit profile <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <Link
        href="/app/tickets"
        className="flex items-center gap-3 rounded-[18px] border border-[#E2E8F0] bg-white p-4"
      >
        <span className="grid h-10 w-10 place-items-center rounded-[11px] bg-[#EFF6FF] text-[#2563EB]"><Ticket className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[#0F172A]">Ticket history</p>
          <p className="mt-0.5 text-xs text-[#64748B]">View your past journeys</p>
        </div>
        <ChevronRight className="h-4 w-4 text-[#94A3B8]" />
      </Link>

      <SettingsGroup title="Account & security">
        <SettingRow icon={User} label="Personal information" onClick={() => pending("Personal information")} />
        <SettingRow icon={Lock} label="Change password" onClick={() => pending("Change password")} />
        <SettingRow icon={Bell} label="Notification preferences" right="Enabled" onClick={() => pending("Notification preferences")} />
      </SettingsGroup>

      <SettingsGroup title="Support & legal">
        <SettingRow icon={HelpCircle} label="Help and support" onClick={() => pending("Help and support")} />
        <SettingRow icon={Shield} label="Privacy policy" onClick={() => pending("Privacy policy")} />
        <SettingRow icon={FileText} label="Terms of service" onClick={() => pending("Terms of service")} />
      </SettingsGroup>

      <button
        onClick={() => {
          logout();
          router.replace("/login");
        }}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#FECACA] bg-white text-sm font-bold text-[#DC2626]"
      >
        <LogOut className="h-4 w-4" /> Sign out
      </button>
    </div>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.16em] text-[#64748B]">{title}</p>
      <div className="overflow-hidden rounded-[18px] border border-[#E2E8F0] bg-white divide-y divide-[#EEF2F7]">{children}</div>
    </section>
  );
}

function SettingRow({ icon: Icon, label, right, onClick }: { icon: typeof User; label: string; right?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
      <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[#F1F5F9] text-[#64748B]"><Icon className="h-4 w-4" /></span>
      <span className="flex-1 text-sm font-bold text-[#0F172A]">{label}</span>
      {right && <span className="rounded-full bg-[#DCFCE7] px-2 py-1 text-[8px] font-bold uppercase text-[#15803D]">{right}</span>}
      <ChevronRight className="h-4 w-4 text-[#94A3B8]" />
    </button>
  );
}
