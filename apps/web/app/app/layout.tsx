"use client";

import { Home, MapPin, Ticket, User } from "lucide-react";
import { MobileShell } from "@/components/shell";
import { RequireAuth } from "@/components/shell";
import type { NavItem } from "@/components/nav";

const nav: NavItem[] = [
  { href: "/app", label: "Home", icon: Home },
  { href: "/app/tickets", label: "Tickets", icon: Ticket },
  { href: "/app/stations", label: "Stations", icon: MapPin },
  { href: "/app/profile", label: "Profile", icon: User }
];

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["STUDENT"]}>
      <MobileShell nav={nav} title="OAU Seat" subtitle="Student">
        {children}
      </MobileShell>
    </RequireAuth>
  );
}
