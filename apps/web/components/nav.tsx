"use client";

import clsx from "clsx";
import { Bus, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";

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

/**
 * Floating iOS-style tab bar. The bar itself is a translucent "liquid glass"
 * pill; the active tab is marked by a sliding capsule behind its icon.
 */
export function BottomNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const activeIndex = items.findIndex((item) => isActive(pathname, item.href));

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 px-4"
      style={{ paddingBottom: "calc(var(--safe-bottom) + 0.75rem)" }}
      aria-label="Primary"
    >
      <ul className="glass relative mx-auto flex w-full max-w-md items-stretch rounded-[26px] border border-white/50 px-1.5 py-1.5">
        {activeIndex >= 0 && (
          <motion.span
            aria-hidden
            className="glass-pill absolute bottom-1.5 left-1.5 top-1.5 rounded-[20px] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]"
            style={{ width: `calc((100% - 0.75rem) / ${items.length})` }}
            initial={false}
            animate={{ x: `${activeIndex * 100}%` }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
          />
        )}
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="relative z-10 flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "flex flex-col items-center gap-0.5 rounded-[20px] px-1 py-1.5 text-[10px] font-medium transition-colors",
                  active ? "text-ink" : "text-ink-muted hover:text-ink"
                )}
              >
                <Icon
                  className={clsx("h-[21px] w-[21px] transition-transform", active && "scale-105")}
                  strokeWidth={active ? 2.4 : 1.9}
                />
                <span className={clsx("truncate", active && "font-semibold")}>{item.label}</span>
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
