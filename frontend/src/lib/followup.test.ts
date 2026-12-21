import { describe, expect, it } from "vitest";
import { NOW, nineAmIn } from "../test/fixtures";
import { followupDay, followupIsPast, followupIso, localDayFromToday, whenIso } from "./followup";

describe("followupIso", () => {
  it.each([
    ["30", 30],
    ["90", 90],
    ["180", 180],
    ["360", 360],
  ] as const)("preset %s lands at 09:00 local, %i days ahead", (choice, days) => {
    expect(followupIso({ choice, customDate: "" }, NOW)).toBe(nineAmIn(days));
  });

  it("uses 09:00 local on a custom date", () => {
    expect(followupIso({ choice: "custom", customDate: "2027-01-22" }, NOW)).toBe(nineAmIn(7));
  });

  it("is undefined while the custom date is empty", () => {
    expect(followupIso({ choice: "custom", customDate: "" }, NOW)).toBeUndefined();
  });

  it("is null for no reminder", () => {
    expect(followupIso({ choice: "none", customDate: "2027-01-22" }, NOW)).toBeNull();
  });
});

describe("localDayFromToday", () => {
  it("rolls over month and year ends", () => {
    expect(localDayFromToday(17, NOW)).toBe("2027-02-01");
    expect(localDayFromToday(365, NOW)).toBe("2028-01-15");
    expect(followupDay({ choice: "30", customDate: "" }, NOW)).toBe("2027-02-14");
  });
});

describe("anchored follow-ups", () => {
  it("counts presets from an anchor day", () => {
    expect(followupDay({ choice: "30", customDate: "" }, "2026-12-01")).toBe("2026-12-31");
    expect(followupIso({ choice: "90", customDate: "" }, "2027-01-15")).toBe(nineAmIn(90));
  });

  it("ignores the anchor for a custom date", () => {
    expect(followupDay({ choice: "custom", customDate: "2027-02-01" }, "2020-01-01")).toBe("2027-02-01");
  });

  it("flags days before today as past", () => {
    expect(followupIsPast("2027-01-14", NOW)).toBe(true);
    expect(followupIsPast("2027-01-15", NOW)).toBe(false);
    expect(followupIsPast(null, NOW)).toBe(false);
  });
});

describe("whenIso", () => {
  it("is now for today and noon local otherwise", () => {
    expect(whenIso("2027-01-15", NOW)).toBe(NOW.toISOString());
    expect(whenIso("2027-01-14", NOW)).toBe(new Date(2027, 0, 14, 12).toISOString());
  });
});
