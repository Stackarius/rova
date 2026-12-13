"use client";

import { Bus, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth, roleHome } from "@/features/auth/auth-context";
import type { Role } from "@/lib/types";
import { BottomNav, LogoMark, SideNav, TopBar, type NavItem } from "@/components/nav";
import { Spinner, cn } from "@/components/ui";

function SkipToContent() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-ink"
    >
      Skip to content
    </a>
  );
}

function FullScreenLoader() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-white">
      <LogoMark className="h-12 w-12 rounded-2xl [&_svg]:h-6 [&_svg]:w-6" />
      <div className="flex items-center gap-2 text-sm text-ink-muted">
        <Spinner /> Loading ROVA…
      </div>
    </div>
  );
}

export function RequireAuth({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/")}`);
      return;
    }
    if (roles && !roles.includes(user.role)) {
      router.replace(roleHome(user.role));
    }
  }, [user, loading, roles, router, pathname]);

  if (loading) return <FullScreenLoader />;
  if (!user) return <FullScreenLoader />;
  if (roles && !roles.includes(user.role)) return <FullScreenLoader />;
  return <>{children}</>;
}

function UserChip() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;
  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-secondary text-[11px] font-bold text-ink">
        {initials}
      </span>
      <button
        onClick={() => {
          logout();
          router.replace("/login");
        }}
        className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-surface-secondary hover:text-ink focus-ring"
        aria-label="Log out"
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}

function DesktopLogout() {
  const { logout } = useAuth();
  const router = useRouter();

  return (
    <button
      type="button"
      onClick={() => {
        logout();
        router.replace("/login");
      }}
      className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 text-sm font-semibold text-white transition-colors hover:border-white/30 hover:bg-white/10 focus-ring"
    >
      <LogOut className="h-4 w-4" />
      Log out
    </button>
  );
}

function StaffDesktopLogout() {
  const { logout } = useAuth();
  const router = useRouter();

  return (
    <button
      type="button"
      onClick={() => {
        logout();
        router.replace("/login");
      }}
      className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold text-ink-muted transition-colors hover:border-primary-light hover:bg-primary-soft hover:text-primary focus-ring"
    >
      <LogOut className="h-4 w-4" />
      Log out
    </button>
  );
}

export function StudentShell({ nav, children }: { nav: NavItem[]; children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const showBottomNav = nav.some((item) => item.href === pathname);
  const wide =
    pathname === "/app" ||
    pathname === "/app/tickets" ||
    pathname === "/app/stations" ||
    pathname === "/app/wallet" ||
    pathname === "/app/profile";
  const initials = (user?.name ?? "ROVA")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-[100dvh] bg-surface-secondary">
      <SkipToContent />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-ink px-4 py-5 lg:flex">
        <Link href="/app" className="flex items-center gap-2.5 px-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/25 text-white">
            <Bus className="h-4 w-4" />
          </span>
          <span className="text-sm font-bold tracking-tight text-white">ROVA</span>
        </Link>

        <div className="mt-8">
          <SideNav items={nav} tone="dark" />
        </div>

        <div className="mt-auto space-y-4">
          <div className="rounded-xl border border-white/10 p-3 text-[10px] leading-relaxed text-white/60">
            <p className="font-semibold uppercase tracking-[0.14em] text-white/50">
              Demonstration data
            </p>
            <p className="mt-1">Simulated campus telemetry</p>
          </div>
          <DesktopLogout />
          <Link
            href="/app/profile"
            className="flex items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-white/5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-white">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">{user?.name}</p>
              <p className="truncate text-[10px] text-white/60">
                {user?.studentId || user?.role.toLowerCase()}
              </p>
            </div>
          </Link>
        </div>
      </aside>

      <div className="lg:pl-64">
        <main
          id="main"
          className={cn(
            "mx-auto w-full px-4 pt-[calc(var(--safe-top)+1rem)] lg:px-8 lg:pb-10 lg:pt-6",
            showBottomNav ? "pb-nav" : "pb-8",
            wide ? "max-w-6xl" : "max-w-md"
          )}
        >
          {children}
        </main>
      </div>

      {showBottomNav && (
        <div className="lg:hidden">
          <BottomNav items={nav} />
        </div>
      )}
    </div>
  );
}

export function MobileShell({
  nav,
  title,
  subtitle,
  children
}: {
  nav: NavItem[];
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const showBottomNav = nav.some((item) => item.href === pathname);
  return (
    <div className="min-h-[100dvh] bg-surface">
      <SkipToContent />
      <TopBar title={title} subtitle={subtitle} right={<UserChip />} />
      <main id="main" className={cn("mx-auto w-full max-w-md px-4 pt-4", showBottomNav ? "pb-nav" : "pb-8")}>{children}</main>
      {showBottomNav && <BottomNav items={nav} />}
    </div>
  );
}

export function StaffShell({
  nav,
  title,
  subtitle,
  children,
  actions
}: {
  nav: NavItem[];
  title: string;
  subtitle?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const pathname = usePathname();
  const showBottomNav = nav.some((item) => item.href === pathname);
  return (
    <div className="min-h-[100dvh] bg-surface">
      <SkipToContent />
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-white px-4 py-5 lg:flex">
        <div className="mb-6 flex items-center gap-2.5">
          <LogoMark />
          <div>
            <p className="text-sm font-bold tracking-tight">ROVA</p>
            <p className="text-[11px] text-ink-muted">{title}</p>
          </div>
        </div>
        <SideNav items={nav} />
        <div className="mt-auto space-y-3">
          <div className="rounded-xl border border-line bg-surface-muted p-3 text-[11px] text-ink-muted">
            Demonstration build. Operational data is labelled demo.
          </div>
          <StaffDesktopLogout />
        </div>
      </aside>

      <div className="lg:pl-60">
        {/* Mobile top bar */}
        <div className="lg:hidden">
          <TopBar title={title} subtitle={subtitle} right={<UserChip />} />
        </div>

        {/* Desktop header */}
        <header className="hidden items-center justify-between border-b border-line bg-white px-8 py-4 lg:flex">
          <div>
            <h1 className="text-lg font-bold tracking-tight">{title}</h1>
            {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-3">
            {actions}
            <UserChip />
          </div>
        </header>

        <main id="main" className={cn("mx-auto w-full max-w-6xl px-4 pt-4 lg:px-8 lg:pb-10 lg:pt-6", showBottomNav ? "pb-nav" : "pb-8")}>
          {actions && <div className="mb-4 lg:hidden">{actions}</div>}
          {children}
        </main>
      </div>

      {showBottomNav && (
        <div className="lg:hidden">
          <BottomNav items={nav} />
        </div>
      )}
    </div>
  );
}
