/** Follow-up choices shared by every form that schedules a reminder. */

export type FollowupChoice = "30" | "90" | "180" | "360" | "custom" | "none";

export interface FollowupValue {
  choice: FollowupChoice;
  /** YYYY-MM-DD, used when choice is "custom". */
  customDate: string;
}

export const FOLLOWUP_OPTIONS: { value: FollowupChoice; label: string }[] = [
  { value: "30", label: "1 month" },
  { value: "90", label: "3 months" },
  { value: "180", label: "6 months" },
  { value: "360", label: "12 months" },
  { value: "custom", label: "Custom date" },
  { value: "none", label: "No reminder" },
];

export const DEFAULT_FOLLOWUP: FollowupValue = { choice: "180", customDate: "" };

/** The server allows two years ahead. */
export const MAX_FOLLOWUP_DAYS = 730;

/** Reminders are due at this hour in the user's time zone. */
const REMINDER_HOUR = 9;

/** The local calendar day `days` from today, as YYYY-MM-DD. */
export function localDayFromToday(days: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return localDay(d);
}

/** A Date's local calendar day, as YYYY-MM-DD. */
export function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The day the reminder lands on, as YYYY-MM-DD; null for none, "" if no custom date yet. */
export function followupDay(value: FollowupValue, now = new Date()): string | null {
  if (value.choice === "none") return null;
  if (value.choice === "custom") return value.customDate;
  return localDayFromToday(Number(value.choice), now);
}

/**
 * The timestamp to send to the API: 09:00 local on the chosen day.
 * null means no reminder; undefined means a custom date is still missing.
 */
export function followupIso(value: FollowupValue, now = new Date()): string | null | undefined {
  const day = followupDay(value, now);
  if (day === null) return null;
  if (!day) return undefined;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, REMINDER_HOUR).toISOString();
}
