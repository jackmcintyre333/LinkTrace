import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, SubscriptionRequiredError, api, downloadExport, forgetLegacyToken } from "./client";

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status, statusText: "x" }))),
  );
}

describe("api client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("api client maps 402 to SubscriptionRequiredError", async () => {
    respond(402, { detail: "subscription_required" });
    const err = await api.createConnection({ first_name: "Ada" } as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SubscriptionRequiredError);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as Error).message).toBe("Your subscription has ended. Resubscribe to keep editing.");
  });

  it("keeps other errors as ApiError with the server's message", async () => {
    respond(409, { detail: "Email already registered" });
    const err = await api.createConnection({ first_name: "Ada" } as never).catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(SubscriptionRequiredError);
    expect((err as Error).message).toBe("Email already registered");
  });
});

describe("request plumbing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  function capture(status = 200, body: unknown = {}) {
    const fetchMock = vi.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(
        status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    return () => {
      const [url, init] = fetchMock.mock.calls.at(-1)!;
      return { url, init, headers: init.headers as Record<string, string> };
    };
  }

  it("sends the session cookie and the CSRF header, never a bearer token", async () => {
    localStorage.setItem("linktrace_token", "old");
    const last = capture(200, {});
    await api.me();
    expect(last().init.credentials).toBe("include");
    expect(last().headers["X-Requested-With"]).toBe("fetch");
    expect(last().headers.Authorization).toBeUndefined();
  });

  it("forgetLegacyToken removes a token left by older builds", () => {
    localStorage.setItem("linktrace_token", "old");
    forgetLegacyToken();
    expect(localStorage.getItem("linktrace_token")).toBeNull();
  });

  it("tells the server the user's time zone", async () => {
    const last = capture(200, {});
    await api.me();
    expect(last().headers["X-Time-Zone"]).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it("returns undefined for 204 responses", async () => {
    capture(204);
    await expect(api.deleteConnection("c1")).resolves.toBeUndefined();
  });

  it("joins FastAPI validation messages", async () => {
    capture(422, { detail: [{ msg: "first" }, { msg: "second" }] });
    await expect(api.me()).rejects.toThrow("first, second");
  });

  it("falls back to the status text when the body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("oops", { status: 500, statusText: "Server Error" }))),
    );
    const err = (await api.me().catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(500);
    expect(err.message).toBe("Server Error");
  });

  it("lets the browser set the multipart header for uploads", async () => {
    const last = capture(200, {});
    await api.previewImport(new File(["a,b"], "people.csv"));
    expect(last().headers["Content-Type"]).toBeUndefined();
    expect(last().init.body).toBeInstanceOf(FormData);
  });

  const calls: [string, () => Promise<unknown>, string, string, unknown?][] = [
    ["register", () => api.register({ email: "e", password: "p" }), "/api/auth/register", "POST", { email: "e", password: "p" }],
    ["loginWithGoogle", () => api.loginWithGoogle("cred"), "/api/auth/google", "POST", { credential: "cred" }],
    ["authConfig", () => api.authConfig(), "/api/auth/config", "GET"],
    ["logout", () => api.logout(), "/api/auth/logout", "POST"],
    ["billingConfig", () => api.billingConfig(), "/api/billing/config", "GET"],
    ["startCheckout", () => api.startCheckout(), "/api/billing/checkout", "POST"],
    ["openPortal", () => api.openPortal(), "/api/billing/portal", "POST"],
    ["completeOnboarding", () => api.completeOnboarding("completed", 3), "/api/auth/me/onboarding", "POST", { outcome: "completed", step: 3 }],
    ["listConnections", () => api.listConnections(), "/api/connections", "GET"],
    ["getConnection", () => api.getConnection("c1"), "/api/connections/c1", "GET"],
    ["createConnection", () => api.createConnection({ first_name: "A" } as never), "/api/connections", "POST", { first_name: "A" }],
    ["updateConnection", () => api.updateConnection("c1", { first_name: "B" } as never), "/api/connections/c1", "PUT", { first_name: "B" }],
    ["deleteConnection", () => api.deleteConnection("c1"), "/api/connections/c1", "DELETE"],
    ["enrichLinkedIn", () => api.enrichLinkedIn("u"), "/api/connections/enrich", "POST", { linkedin_url: "u" }],
    ["remapImport", () => api.remapImport({ headers: [], rows: [] } as never, ["first_name"] as never), "/api/connections/import/remap", "POST", { headers: [], rows: [], mapping: ["first_name"] }],
    ["commitImport", () => api.commitImport([], "2027-01-01"), "/api/connections/import", "POST", { rows: [], default_date: "2027-01-01" }],
    ["listInteractions", () => api.listInteractions("c1"), "/api/connections/c1/interactions", "GET"],
    ["createInteraction", () => api.createInteraction("c1", { summary: "s" } as never), "/api/connections/c1/interactions", "POST", { summary: "s" }],
    ["updateInteraction", () => api.updateInteraction("c1", "i1", { summary: "t" } as never), "/api/connections/c1/interactions/i1", "PATCH", { summary: "t" }],
    ["deleteInteraction", () => api.deleteInteraction("c1", "i1"), "/api/connections/c1/interactions/i1", "DELETE"],
    ["upcomingReminders", () => api.upcomingReminders(), "/api/reminders/upcoming", "GET"],
    ["notificationSettings", () => api.notificationSettings(), "/api/notifications/settings", "GET"],
    ["subscribeEmailReminders", () => api.subscribeEmailReminders(), "/api/notifications/email/subscribe", "POST"],
    ["unsubscribeEmailReminders", () => api.unsubscribeEmailReminders(), "/api/notifications/email/unsubscribe", "POST"],
    ["confirmEmailReminders", () => api.confirmEmailReminders("t"), "/api/notifications/email/confirm", "POST", { token: "t" }],
    ["unsubscribeEmailRemindersByLink", () => api.unsubscribeEmailRemindersByLink("t"), "/api/notifications/email/unsubscribe-link", "POST", { token: "t" }],
  ];

  it.each(calls)("%s calls the right endpoint", async (_name, call, url, method, body) => {
    const last = capture(200, {});
    await call();
    expect(last().url).toBe(url);
    expect(last().init.method ?? "GET").toBe(method);
    if (body !== undefined) expect(JSON.parse(last().init.body as string)).toEqual(body);
  });
});

describe("downloadExport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("downloads the CSV with the session cookie and time zone", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("a,b", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    const createObjectURL = vi.fn(() => "blob:x");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await downloadExport();

    expect(fetchMock).toHaveBeenCalledWith("/api/connections/export.csv", {
      credentials: "include",
      headers: { "X-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone, "X-Requested-With": "fetch" },
    });
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:x");
  });

  it("throws a friendly error when the download fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("", { status: 500 }))));
    await expect(downloadExport()).rejects.toThrow("Couldn't download your data. Please try again.");
  });
});
