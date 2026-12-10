"use client";

import clsx from "clsx";
import { Bus, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export function isActive(pathname: string, href: string): boolean {
  if (href === "/app" || href === "/operator" || href === "/coordinator" || href === "/admin") {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(href + "/");
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={clsx(
        "flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-white",
        className
      )}
    >
      <Bus className="h-4 w-4" strokeWidth={2.2} />
    </span>
  );
}

export function BottomNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur"
      style={{ paddingBottom: "var(--safe-bottom)" }}
      aria-label="Primary"
    >
      <ul className="mx-auto flex w-full max-w-md items-stretch justify-between px-2">
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                className={clsx(
                  "flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors",
                  active ? "text-ink" : "text-ink-muted hover:text-ink"
                )}
              >
                <span
                  className={clsx(
                    "flex h-8 w-12 items-center justify-center rounded-full transition-colors",
                    active && "bg-surface-secondary"
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.4 : 2} />
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function SideNav({
  items,
  tone = "light"
}: {
  items: NavItem[];
  tone?: "light" | "dark";
}) {
  const pathname = usePathname();
  return (
    <nav className="space-y-1">
      {items.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={clsx(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
              tone === "dark"
                ? active
                  ? "bg-white/10 text-white"
                  : "text-white/45 hover:bg-white/5 hover:text-white"
                : active
                  ? "bg-ink text-white"
                  : "text-ink-muted hover:bg-surface-secondary hover:text-ink"
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
            {item.label}
            {active && <ChevronRight className="ml-auto h-4 w-4" />}
          </Link>
        );
      })}
    </nav>
  );
}

export function TopBar({
  title,
  subtitle,
  right
}: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/90 backdrop-blur safe-top">
      <div className="mx-auto flex w-full max-w-md items-center gap-3 px-4 py-3">
        <LogoMark />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold tracking-tight text-ink">{title || "OAU Seat"}</p>
          {subtitle && <p className="truncate text-xs text-ink-muted">{subtitle}</p>}
        </div>
        {right}
      </div>
    </header>
  );
}
