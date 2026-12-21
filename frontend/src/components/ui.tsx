import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { avatarTone, initials } from "../lib/utils";
import { Icon } from "./Icon";

const AVATAR_SIZES = {
  sm: "size-8 text-[13px]",
  md: "size-10 text-[15px]",
  lg: "size-16 text-2xl",
} as const;

export function Avatar({
  first,
  last,
  seed,
  size = "md",
}: {
  first: string | null;
  last: string | null;
  /** Stable id, so a person keeps their color when renamed. */
  seed: string;
  size?: keyof typeof AVATAR_SIZES;
}) {
  return (
    <span aria-hidden="true" className={`avatar avatar-${avatarTone(seed)} ${AVATAR_SIZES[size]}`}>
      {initials(first, last)}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { to: string; label: string };
}) {
  return (
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link
            to={back.to}
            className="-ml-1 mb-3 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm text-ink-3 transition-colors hover:text-ink"
          >
            <Icon name="back" className="size-3.5" />
            {back.label}
          </Link>
        )}
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="font-display text-3xl leading-tight font-medium text-balance sm:text-[2.1rem]">
          {title}
        </h1>
        {description && <p className="mt-2 max-w-2xl text-pretty text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

const ALERT_TONES = {
  error: "border-danger/30 bg-danger-soft text-danger",
  success: "border-accent/25 bg-accent-soft text-accent",
  info: "border-line bg-sunken text-ink-2",
} as const;

export function Alert({
  tone = "error",
  children,
  className = "",
}: {
  tone?: keyof typeof ALERT_TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm ${ALERT_TONES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  tour,
}: {
  /** `data-tour` anchor for the onboarding tour. */
  tour?: string;
  icon?: Parameters<typeof Icon>[0]["name"];
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div data-tour={tour} className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center">
      {icon && (
        <span className="mx-auto mb-4 flex size-11 items-center justify-center rounded-full bg-sunken text-ink-3">
          <Icon name={icon} className="size-5" />
        </span>
      )}
      <p className="font-display text-lg font-medium">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-sm text-sm text-pretty text-ink-2">{children}</div>}
      {action && <div className="mt-5 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

/** Placeholder rows shaped like the content, so the page doesn't jump on load. */
export function Loading({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="space-y-8">
      <div className="space-y-3">
        <div className="h-3 w-24 animate-pulse rounded bg-sunken" />
        <div className="h-8 w-64 animate-pulse rounded-lg bg-sunken" />
      </div>
      <div className="card divide-y divide-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4">
            <div className="size-10 animate-pulse rounded-full bg-sunken" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-40 animate-pulse rounded bg-sunken" />
              <div className="h-3 w-56 animate-pulse rounded bg-sunken" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A radio group drawn as tappable chips. Arrow keys work natively. */
export function Choice<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
  hint,
  compact = false,
}: {
  compact?: boolean;
  name: string;
  legend: ReactNode;
  value: T | "";
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  hint?: ReactNode;
}) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map((opt) => (
          <label
            key={opt.value}
            className={`inline-flex cursor-pointer items-center gap-2 border border-line-strong bg-surface font-medium ${compact ? "min-h-9 rounded-lg px-3 text-[13px]" : "min-h-10 rounded-xl px-3.5 text-sm"} text-ink-2 transition-colors select-none hover:border-ink-3 hover:text-ink has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={value === opt.value}
              onChange={() => onChange(opt.value)}
              className="sr-only"
            />
            {opt.label}
          </label>
        ))}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </fieldset>
  );
}

/** Staggered entrance for list items; capped so long lists don't crawl in. */
export function rise(index: number) {
  return { animationDelay: `${Math.min(index, 8) * 35}ms` };
}
