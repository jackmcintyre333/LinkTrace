import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import nginxConf from "../nginx.conf?raw";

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

describe("index.html third-party loads", () => {
  it("does not pull stylesheets or fonts from Google Fonts", () => {
    expect(html).not.toContain("fonts.googleapis.com");
    expect(html).not.toContain("fonts.gstatic.com");
  });
});

describe("nginx Content-Security-Policy", () => {
  it("lets Cloudflare Web Analytics load and report", () => {
    const csp = nginxConf.match(/Content-Security-Policy "([^"]*)"/)?.[1] ?? "";
    // The injected script's path carries a version, so the whole host is allowed.
    expect(csp).toMatch(/script-src [^;]*https:\/\/static\.cloudflareinsights\.com[ ;]/);
    expect(csp).toMatch(/connect-src 'self'/);
  });
});
