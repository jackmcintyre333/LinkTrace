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
  notes_summary: "Notes",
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
