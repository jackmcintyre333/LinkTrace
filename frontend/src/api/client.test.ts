import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, SubscriptionRequiredError, api } from "./client";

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
