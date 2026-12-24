import { afterEach, describe, expect, it, vi } from "vitest";
import { redirectTo } from "./redirect";

describe("redirectTo", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("navigates the window", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    redirectTo("https://checkout.stripe.test/s");
    expect(assign).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });
});
