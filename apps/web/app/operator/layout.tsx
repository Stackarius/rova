"use client";

import { Bus, History, Home, ScanLine, User } from "lucide-react";
import { MobileShell, RequireAuth } from "@/components/shell";
import type { NavItem } from "@/components/nav";

const nav: NavItem[] = [
  { href: "/operator", label: "Home", icon: Home },
  { href: "/operator/scan", label: "Scan", icon: ScanLine },
  { href: "/operator/provider", label: "Provider", icon: Bus },
  { href: "/operator/history", label: "History", icon: History },
  { href: "/operator/profile", label: "Profile", icon: User }
];

export default function OperatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["OPERATOR", "ADMIN"]}>
      <MobileShell nav={nav} title="Operator" subtitle="Ticket validation">
        {children}
      </MobileShell>
    </RequireAuth>
  );
}
