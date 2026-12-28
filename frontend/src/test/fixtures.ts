import { afterEach, beforeEach, vi } from "vitest";
import type { Connection, User } from "../types";

/** "Now" in every follow-up test: 15 Jan 2027, 14:00 local time. */
export const NOW = new Date(2027, 0, 15, 14, 0);

/** 09:00 local, `days` after NOW: what a follow-up choice should send. */
export function nineAmIn(days: number): string {
  return new Date(2027, 0, 15 + days, 9).toISOString();
}

/** Freeze Date only, so user-event's real timers keep working. */
export function freezeTime() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

export function makeConnection(overrides: Partial<Connection> = {}): Connection {
  return {
    id: "c1",
    first_name: "Ada",
    last_name: "Lovelace",
    email: null,
    phone_number: null,
    linkedin_url: "https://www.linkedin.com/in/ada",
    job_title: null,
    company: "Analytical Engines",
    status: "connected",
    source: null,
    last_contacted_at: null,
    next_followup_at: null,
    notes_summary: "Met at a conference",
    connected_on: "2026-06-01",
    linkedin_not_applicable: false,
    company_not_applicable: false,
    missing_fields: [],
    created_at: "2026-06-01T12:00:00Z",
    updated_at: "2026-06-01T12:00:00Z",
    ...overrides,
  };
}

/** A signed-in user on a live trial; override fields per test. */
export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    email: "ada@example.com",
    first_name: "Ada",
    last_name: null,
    onboarding_completed_at: "2026-12-01T10:00:00Z",
    subscription_status: "trialing",
    trial_ends_at: null,
    current_period_end: null,
    cancel_at_period_end: false,
    is_founding_member: false,
    has_password: true,
    ...overrides,
  };
}
