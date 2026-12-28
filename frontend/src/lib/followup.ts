/** Follow-up choices shared by every form that schedules a reminder. */

/** Presets are calendar months, as in the import. */
export type FollowupChoice = "1" | "3" | "6" | "12" | "custom" | "none";

export interface FollowupValue {
  choice: FollowupChoice;
  /** YYYY-MM-DD, used when choice is "custom". */
  customDate: string;
}

export const FOLLOWUP_OPTIONS: { value: FollowupChoice; label: string }[] = [
  { value: "1", label: "1 month" },
  { value: "3", label: "3 months" },
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "custom", label: "Custom date" },
  { value: "none", label: "No reminder" },
];

export const DEFAULT_FOLLOWUP: FollowupValue = { choice: "6", customDate: "" };

/** The server allows two years ahead. */
export const MAX_FOLLOWUP_DAYS = 730;

/** Reminders are due at this hour in the user's time zone. */
const REMINDER_HOUR = 9;

/** The local calendar day `days` after `now` (default today), as YYYY-MM-DD. */
export function localDayFromToday(days: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return localDay(d);
}

/** The local day `months` calendar months after `from`, clamped to the month's end (Jan 31 + 1 → Feb 28). */
export function addMonths(from: Date, months: number): string {
  const target = new Date(from.getFullYear(), from.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(from.getDate(), lastDay));
  return localDay(target);
}

/** A Date's local calendar day, as YYYY-MM-DD. */
export function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A YYYY-MM-DD day as a local Date at `hour`. */
export function dayAt(day: string, hour: number): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, hour);
}

/**
 * When something happened, for the API: the current time for today (so it
 * sorts after earlier entries), otherwise noon local on that day.
 */
export function whenIso(day: string, now = new Date()): string {
  return day === localDay(now) ? now.toISOString() : dayAt(day, 12).toISOString();
}

/** Minutes this browser's time zone is ahead of UTC at `iso` (New York in winter: -300). */
export function utcOffsetMinutes(iso: string): number {
  return 0 - new Date(iso).getTimezoneOffset();
}

/**
 * The day the reminder lands on, as YYYY-MM-DD; null for none, "" if no custom date yet.
 * Presets count from `anchor` (a Date, or a YYYY-MM-DD day such as the interaction date).
 */
export function followupDay(value: FollowupValue, anchor: Date | string = new Date()): string | null {
  if (value.choice === "none") return null;
  if (value.choice === "custom") return value.customDate;
  const from = typeof anchor === "string" ? (anchor ? dayAt(anchor, 12) : new Date()) : anchor;
  return addMonths(from, Number(value.choice));
}

/** True when the reminder day is before today: the server makes it due now. */
export function followupIsPast(day: string | null, now = new Date()): boolean {
  return !!day && day < localDay(now);
}

/**
 * The timestamp to send to the API: 09:00 local on the chosen day.
 * null means no reminder; undefined means a custom date is still missing.
 */
export function followupIso(value: FollowupValue, anchor: Date | string = new Date()): string | null | undefined {
  const day = followupDay(value, anchor);
  if (day === null) return null;
  if (!day) return undefined;
  return dayAt(day, REMINDER_HOUR).toISOString();
}
