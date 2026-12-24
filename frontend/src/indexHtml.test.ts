// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(__dirname, "../index.html"), "utf8");
const meta = (attr: string, key: string) =>
  html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1];

describe("index.html link previews", () => {
  it("has a social preview image and large card", () => {
    expect(meta("property", "og:image")).toBe("https://linktrace.org/og-image.png");
    expect(meta("name", "twitter:card")).toBe("summary_large_image");
  });

  it("describes the product in plain words", () => {
    expect(meta("name", "description")).toMatch(/people you meet/);
    expect(html).toMatch(/<title>LinkTrace: remember who you met and when to follow up<\/title>/);
    expect(html).not.toMatch(/\bCRM\b/);
  });
});
