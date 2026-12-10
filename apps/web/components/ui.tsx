"use client";

import clsx from "clsx";
import { Loader2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export function cn(...inputs: Array<string | false | null | undefined>) {
  return clsx(inputs);
}

/* --------------------------------- Button -------------------------------- */

type ButtonVariant =
  | "primary"
  | "brand"
  | "secondary"
  | "ghost"
  | "danger"
  | "success"
  | "inverse"
  | "inverseOutline"
  | "dangerOutline";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  pill?: boolean;
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-ink text-white hover:bg-ink-soft active:bg-black disabled:bg-neutral-400",
  brand: "bg-primary text-white hover:bg-primary-dark active:bg-primary-dark disabled:bg-neutral-400",
  secondary: "bg-white text-ink border border-line hover:bg-surface-secondary active:bg-neutral-100",
  ghost: "bg-transparent text-ink hover:bg-surface-secondary",
  danger: "bg-danger text-white hover:bg-red-800",
  success: "bg-success text-white hover:bg-green-800",
  inverse: "bg-white text-ink hover:bg-white/90 active:bg-white/80",
  inverseOutline: "border border-white/25 bg-transparent text-white hover:bg-white/5 active:bg-white/10",
  dangerOutline: "border border-danger bg-white text-danger hover:bg-red-50 active:bg-red-100"
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-4 text-[15px]",
  lg: "h-13 px-5 text-base"
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = "primary",
    size = "md",
    loading,
    fullWidth,
    pill,
    children,
    disabled,
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 font-semibold transition-colors focus-ring disabled:cursor-not-allowed",
        pill ? "rounded-full" : "rounded-xl",
        buttonVariants[variant],
        buttonSizes[size],
        size === "lg" && "h-[52px]",
        fullWidth && "w-full",
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

/* ---------------------------------- Card --------------------------------- */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("card", className)}>{children}</div>;
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("p-4", className)}>{children}</div>;
}

/* --------------------------------- Badge --------------------------------- */

type BadgeTone = "neutral" | "success" | "danger" | "warn" | "outline" | "dark";
const badgeTones: Record<BadgeTone, string> = {
  neutral: "bg-surface-secondary text-ink",
  success: "bg-green-50 text-success",
  danger: "bg-red-50 text-danger",
  warn: "bg-amber-50 text-warn",
  outline: "border border-line text-ink-muted",
  dark: "bg-ink text-white"
};

export function Badge({
  tone = "neutral",
  children,
  className
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        badgeTones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/* --------------------------------- Inputs -------------------------------- */

interface FieldProps {
  label?: string;
  hint?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & FieldProps>(
  function Input({ label, hint, error, className, id, ...props }, ref) {
    const inputId = id || props.name;
    return (
      <label htmlFor={inputId} className="block">
        {label && <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>}
        <input
          ref={ref}
          id={inputId}
          className={cn(
            "h-12 w-full rounded-xl border bg-white px-3.5 text-[15px] text-ink placeholder:text-ink-muted focus-ring",
            error ? "border-danger" : "border-line",
            className
          )}
          {...props}
        />
        {error ? (
          <span className="mt-1 block text-xs text-danger">{error}</span>
        ) : hint ? (
          <span className="mt-1 block text-xs text-ink-muted">{hint}</span>
        ) : null}
      </label>
    );
  }
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & FieldProps>(
  function Select({ label, hint, error, className, id, children, ...props }, ref) {
    const inputId = id || props.name;
    return (
      <label htmlFor={inputId} className="block">
        {label && <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>}
        <select
          ref={ref}
          id={inputId}
          className={cn(
            "h-12 w-full appearance-none rounded-xl border bg-white px-3.5 text-[15px] text-ink focus-ring",
            error ? "border-danger" : "border-line",
            className
          )}
          {...props}
        >
          {children}
        </select>
        {hint && !error && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}
        {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
      </label>
    );
  }
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & FieldProps
>(function Textarea({ label, hint, error, className, id, ...props }, ref) {
  const inputId = id || props.name;
  return (
    <label htmlFor={inputId} className="block">
      {label && <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>}
      <textarea
        ref={ref}
        id={inputId}
        className={cn(
          "min-h-24 w-full rounded-xl border bg-white px-3.5 py-3 text-[15px] text-ink placeholder:text-ink-muted focus-ring",
          error ? "border-danger" : "border-line",
          className
        )}
        {...props}
      />
      {hint && !error && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </label>
  );
});

/* -------------------------------- Feedback ------------------------------- */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-ink-muted", className)} aria-hidden />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-surface-muted px-6 py-10 text-center">
      {Icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-secondary">
          <Icon className="h-5 w-5 text-ink-muted" />
        </div>
      )}
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Alert({
  tone = "neutral",
  title,
  children
}: {
  tone?: "neutral" | "success" | "danger" | "warn";
  title?: string;
  children: ReactNode;
}) {
  const tones = {
    neutral: "border-line bg-surface-muted text-ink",
    success: "border-green-200 bg-green-50 text-green-900",
    danger: "border-red-200 bg-red-50 text-red-900",
    warn: "border-amber-200 bg-amber-50 text-amber-900"
  };
  return (
    <div className={cn("rounded-xl border px-3.5 py-3 text-sm", tones[tone])}>
      {title && <p className="mb-0.5 font-semibold">{title}</p>}
      <div className="[&_a]:underline">{children}</div>
    </div>
  );
}

/* --------------------------------- Layout -------------------------------- */

export function ScreenHeader({
  title,
  subtitle,
  backHref,
  action
}: {
  title: string;
  subtitle?: string;
  backHref?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        {backHref && (
          <Link href={backHref} className="mb-1 inline-flex items-center text-sm text-ink-muted hover:text-ink">
            ← Back
          </Link>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function SectionTitle({
  children,
  action
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">{children}</h2>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "danger" | "warn" | "success";
}) {
  const toneClass =
    tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : tone === "success" ? "text-success" : "text-ink";
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold tracking-tight", toneClass)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <div className={cn("h-px w-full bg-line", className)} />;
}

export function StatusDot({ tone }: { tone: "success" | "danger" | "warn" | "neutral" }) {
  const colors = {
    success: "bg-success",
    danger: "bg-danger",
    warn: "bg-amber-500",
    neutral: "bg-neutral-400"
  };
  return <span className={cn("inline-block h-2 w-2 rounded-full", colors[tone])} />;
}
