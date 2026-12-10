"use client";

import { Bus, LayoutDashboard, ScrollText, Tags, Users } from "lucide-react";
import { RequireAuth, StaffShell } from "@/components/shell";
import type { NavItem } from "@/components/nav";

const nav: NavItem[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/catalog", label: "Catalog", icon: Tags },
  { href: "/admin/vehicles", label: "Vehicles", icon: Bus },
  { href: "/admin/audit", label: "Audit", icon: ScrollText }
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["ADMIN"]}>
      <StaffShell nav={nav} title="Admin" subtitle="Platform management">
        {children}
      </StaffShell>
    </RequireAuth>
  );
}
