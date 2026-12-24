import { afterEach, describe, expect, it, vi } from "vitest";
import { freezeTime, makeConnection } from "../test/fixtures";
import {
  avatarTone,
  byReviewPriority,
  connectionName,
  daysFromToday,
  formatDate,
  formatDateTime,
  formatDay,
  greeting,
  initials,
  missingSummary,
  plural,
  relativeDay,
  roleLine,
  todayIso,
} from "./utils";

describe("utils", () => {
  freezeTime();
  afterEach(() => vi.useRealTimers());

  it("names people, with a fallback", () => {
    expect(connectionName("Ada", null)).toBe("Ada");
    expect(connectionName(null, null)).toBe("Unnamed connection");
  });

  it("formats dates and handles missing ones", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDateTime(null)).toBe("—");
    expect(formatDay(null)).toBe("—");
    expect(formatDate("2027-01-15T12:00:00")).toMatch(/2027/);
    expect(formatDateTime("2027-01-15T12:00:00")).toMatch(/2027/);
    expect(formatDay("2027-01-15")).toMatch(/15/);
  });

  it("summarises missing fields", () => {
    expect(missingSummary(["linkedin_url", "company"])).toBe("linkedin, company");
  });

  it("knows today's date", () => {
    expect(todayIso()).toBe("2027-01-15");
  });

  it("makes initials and stable avatar tones", () => {
    expect(initials(" ada", "lovelace")).toBe("AL");
    expect(initials(null, null)).toBe("?");
    expect(avatarTone("abc")).toBe(avatarTone("abc"));
    expect(avatarTone("abc")).toBeGreaterThanOrEqual(0);
    expect(avatarTone("abc")).toBeLessThan(6);
  });

  it("counts calendar days, including bare dates", () => {
    expect(daysFromToday("2027-01-16")).toBe(1);
    expect(daysFromToday("2027-01-14T23:00:00")).toBe(-1);
  });

  it.each([
    [null, "—"],
    ["2027-01-15T09:00:00", "today"],
    ["2027-02-05T09:00:00", "in 3 weeks"],
    ["2027-05-15T09:00:00", "in 4 months"],
    ["2025-01-15T09:00:00", "2 years ago"],
  ])("relativeDay(%s) = %s", (iso, text) => {
    expect(relativeDay(iso)).toBe(text);
  });

  it.each([
    [3, "Up late"],
    [9, "Good morning"],
    [14, "Good afternoon"],
    [20, "Good evening"],
  ])("greets at %i:00 with %s", (hour, text) => {
    vi.setSystemTime(new Date(2027, 0, 15, hour));
    expect(greeting()).toBe(text);
  });

  it("joins role and pluralises", () => {
    expect(roleLine("CTO", "Acme")).toBe("CTO at Acme");
    expect(roleLine(null, "Acme")).toBe("Acme");
    expect(plural(1, "person", "people")).toBe("1 person");
    expect(plural(2, "dog")).toBe("2 dogs");
  });

  it("orders the walkthrough by status, then by how much is missing", () => {
    const pending = makeConnection({ status: "pending", missing_fields: ["company"] });
    const sparse = makeConnection({ status: "connected", missing_fields: ["company", "linkedin_url"] });
    const full = makeConnection({ status: "connected", missing_fields: ["company"] });
    expect([pending, full, sparse].sort(byReviewPriority)).toEqual([sparse, full, pending]);
  });
});
