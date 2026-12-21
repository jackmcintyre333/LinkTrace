import type { Connection, MissingField } from "../types";

export function connectionName(
  first: string | null,
  last: string | null,
): string {
  const name = [first, last].filter(Boolean).join(" ");
  return name || "Unnamed connection";
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export const MISSING_FIELD_LABELS: Record<MissingField, string> = {
  status: "Status",
  connected_on: "When you connected",
  notes_summary: "General personal details",
  linkedin_url: "LinkedIn",
  company: "Company",
};

export function missingSummary(fields: MissingField[]): string {
  return fields.map((f) => MISSING_FIELD_LABELS[f].toLowerCase()).join(", ");
}

/** Today in the user's time zone, as YYYY-MM-DD. */
export function todayIso(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** A YYYY-MM-DD date shown as a calendar day, without time-zone shifting. */
export function formatDay(day: string | null): string {
  if (!day) return "—";
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function initials(first: string | null, last: string | null): string {
  const letters = [first, last].map((s) => s?.trim()[0] ?? "").join("");
  return letters.toUpperCase() || "?";
}

/** One of six avatar tones, stable for a given id. */
export function avatarTone(seed: string): number {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 6;
}

const DAY_MS = 86_400_000;

/** Whole calendar days from today to the given date (negative = in the past). */
export function daysFromToday(iso: string): number {
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((start(date) - start(new Date())) / DAY_MS);
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** "today", "in 3 days", "2 weeks ago", "in 5 months". */
export function relativeDay(iso: string | null): string {
  if (!iso) return "—";
  const days = daysFromToday(iso);
  const abs = Math.abs(days);
  if (abs < 14) return rtf.format(days, "day");
  if (abs < 60) return rtf.format(Math.round(days / 7), "week");
  if (abs < 365) return rtf.format(Math.round(days / 30), "month");
  return rtf.format(Math.round(days / 365), "year");
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function roleLine(jobTitle: string | null, company: string | null): string {
  return [jobTitle, company].filter(Boolean).join(" at ");
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

const STATUS_ORDER: Record<Connection["status"], number> = {
  connected: 0,
  pending: 1,
  unknown: 2,
  not_connected: 3,
};

/** Walkthrough order: connected first, then most fields missing. */
export function byReviewPriority(a: Connection, b: Connection): number {
  return (
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
    b.missing_fields.length - a.missing_fields.length
  );
}
