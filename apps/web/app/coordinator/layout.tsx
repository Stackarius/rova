"use client";

import { Bus, LayoutDashboard, Route, Signal, User, Waypoints } from "lucide-react";
import { RequireAuth, StaffShell } from "@/components/shell";
import type { NavItem } from "@/components/nav";

const nav: NavItem[] = [
  { href: "/coordinator", label: "Overview", icon: LayoutDashboard },
  { href: "/coordinator/deployments", label: "Deployments", icon: Route },
  { href: "/coordinator/fleet", label: "Fleet", icon: Bus },
  { href: "/coordinator/queues", label: "Stations", icon: Signal },
  { href: "/coordinator/transport", label: "Transport", icon: Waypoints },
  { href: "/coordinator/profile", label: "Profile", icon: User }
];

export default function CoordinatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["COORDINATOR", "ADMIN"]}>
      <StaffShell nav={nav} title="Coordinator" subtitle="Fleet operations">
        {children}
      </StaffShell>
    </RequireAuth>
  );
}
