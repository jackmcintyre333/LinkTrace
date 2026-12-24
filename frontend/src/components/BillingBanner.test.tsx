import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { redirectTo } from "../lib/redirect";
import { NOW, freezeTime, makeUser } from "../test/fixtures";
import { BillingBanner } from "./BillingBanner";

vi.mock("../api/client", () => ({ api: { openPortal: vi.fn(), startCheckout: vi.fn() } }));
vi.mock("../lib/redirect", () => ({ redirectTo: vi.fn() }));

const inHours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

describe("BillingBanner", () => {
  freezeTime();
  beforeEach(() => {
    vi.mocked(api.openPortal).mockResolvedValue({ url: "https://billing.stripe.test/p" });
    vi.mocked(api.startCheckout).mockResolvedValue({ url: "https://checkout.stripe.test/s" });
  });

  it("counts trial days left, rounding up", () => {
    render(<BillingBanner user={makeUser({ subscription_status: "trialing", trial_ends_at: inHours(3 * 24 + 5) })} />);
    expect(screen.getByRole("status")).toHaveTextContent("Free trial: 4 days left.");
  });

  it("says last day when under a day remains", () => {
    render(<BillingBanner user={makeUser({ subscription_status: "trialing", trial_ends_at: inHours(5) })} />);
    expect(screen.getByRole("status")).toHaveTextContent("Free trial: last day.");
  });

  it("opens the billing portal from the trial banner", async () => {
    render(<BillingBanner user={makeUser({ subscription_status: "trialing", trial_ends_at: inHours(48) })} />);
    await userEvent.click(screen.getByRole("button", { name: "Manage billing" }));
    expect(redirectTo).toHaveBeenCalledWith("https://billing.stripe.test/p");
  });

  it("warns about a failed payment", () => {
    render(<BillingBanner user={makeUser({ subscription_status: "past_due" })} />);
    expect(screen.getByRole("status")).toHaveTextContent("Your last payment didn't go through.");
    expect(screen.getByRole("button", { name: "Update card" })).toBeInTheDocument();
  });

  it("offers to resubscribe after the subscription ends", async () => {
    render(<BillingBanner user={makeUser({ subscription_status: "canceled" })} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your subscription has ended. Your people are safe and read-only.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Resubscribe" }));
    expect(redirectTo).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });

  it("shows nothing for an active subscription", () => {
    const { container } = render(<BillingBanner user={makeUser({ subscription_status: "active" })} />);
    expect(container).toBeEmptyDOMElement();
  });
});
