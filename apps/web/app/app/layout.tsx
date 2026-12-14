"use client";

import { Home, MapPin, Route, Ticket, User } from "lucide-react";
import { RequireAuth, StudentShell } from "@/components/shell";
import type { NavItem } from "@/components/nav";

const nav: NavItem[] = [
  { href: "/app", label: "Home", icon: Home },
  { href: "/app/transport", label: "Transport", icon: Route },
  { href: "/app/stations", label: "Stations", icon: MapPin },
  { href: "/app/tickets", label: "Tickets", icon: Ticket },
  { href: "/app/profile", label: "Profile", icon: User }
];

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["STUDENT"]}>
      <StudentShell nav={nav}>{children}</StudentShell>
    </RequireAuth>
  );
}
