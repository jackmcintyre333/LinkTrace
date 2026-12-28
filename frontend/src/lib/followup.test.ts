import { describe, expect, it } from "vitest";
import { NOW, nineAmIn } from "../test/fixtures";
import { addMonths, followupDay, followupIsPast, followupIso, localDayFromToday, utcOffsetMinutes, whenIso } from "./followup";

describe("followupIso", () => {
  it.each([
    ["1", 31],
    ["3", 90],
    ["6", 181],
    ["12", 365],
  ] as const)("preset of %s calendar months lands at 09:00 local, %i days ahead", (choice, days) => {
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
    expect(followupDay({ choice: "1", customDate: "" }, NOW)).toBe("2027-02-15");
  });
});

describe("anchored follow-ups", () => {
  it("counts presets from an anchor day", () => {
    expect(followupDay({ choice: "1", customDate: "" }, "2026-12-01")).toBe("2027-01-01");
    expect(followupDay({ choice: "1", customDate: "" }, "2026-12-20")).toBe("2027-01-20");
    expect(followupIso({ choice: "3", customDate: "" }, "2027-01-15")).toBe(nineAmIn(90));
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

describe("addMonths", () => {
  it("clamps to the end of shorter months", () => {
    expect(addMonths(new Date(2027, 0, 31, 12), 1)).toBe("2027-02-28");
    expect(addMonths(new Date(2028, 0, 31, 12), 1)).toBe("2028-02-29");
    expect(addMonths(new Date(2026, 10, 30, 12), 3)).toBe("2027-02-28");
    expect(addMonths(new Date(2026, 11, 21, 12), 6)).toBe("2027-06-21");
    expect(addMonths(new Date(2026, 11, 21, 12), 12)).toBe("2027-12-21");
  });
});

describe("whenIso", () => {
  it("is now for today and noon local otherwise", () => {
    expect(whenIso("2027-01-15", NOW)).toBe(NOW.toISOString());
    expect(whenIso("2027-01-14", NOW)).toBe(new Date(2027, 0, 14, 12).toISOString());
  });
});

describe("utcOffsetMinutes", () => {
  it("turns a UTC time back into the local wall clock", () => {
    const local = new Date(2027, 0, 14, 12);
    const iso = local.toISOString();
    const shifted = new Date(Date.parse(iso) + utcOffsetMinutes(iso) * 60_000);
    expect(shifted.toISOString()).toBe("2027-01-14T12:00:00.000Z");
  });
});
