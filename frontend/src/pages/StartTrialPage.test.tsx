import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { readStashedCoupon, stashCoupon } from "../lib/coupon";
import { redirectTo } from "../lib/redirect";
import { makeUser } from "../test/fixtures";
import type { BillingConfig, User } from "../types";
import { StartTrialPage } from "./StartTrialPage";

let billingConfig: BillingConfig;
let user: User;
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ billingConfig, user, logout: vi.fn() }) }));
vi.mock("../api/client", () => ({ api: { startCheckout: vi.fn() } }));
vi.mock("../lib/redirect", () => ({ redirectTo: vi.fn() }));

const config = (founding_available: boolean): BillingConfig => ({
  enabled: true,
  founding_available,
  trial_days: 14,
});

function renderPage() {
  return render(
    <MemoryRouter>
      <StartTrialPage />
    </MemoryRouter>,
  );
}

describe("StartTrialPage", () => {
  beforeEach(() => {
    vi.mocked(api.startCheckout).mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    billingConfig = config(true);
    user = makeUser({ subscription_status: null, trial_ends_at: null });
    sessionStorage.clear();
  });

  it("sends a coupon code to checkout", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Have a coupon code?" }));
    await userEvent.type(screen.getByLabelText("Coupon code"), "FREEFOREVER");
    await userEvent.click(screen.getByRole("button", { name: "Start free trial" }));
    expect(api.startCheckout).toHaveBeenCalledWith("FREEFOREVER");
  });

  it("picks up a coupon refused at sign-up, with the reason", async () => {
    stashCoupon("NOPE", "That coupon code isn't valid.");
    renderPage();
    expect(screen.getByLabelText("Coupon code")).toHaveValue("NOPE");
    expect(screen.getByText("That coupon code isn't valid.")).toBeInTheDocument();
    expect(readStashedCoupon()).toBeNull();
  });

  it("picks up a coupon refused after the page is already showing", async () => {
    renderPage();
    act(() => stashCoupon("NOPE", "That coupon code isn't valid."));
    expect(await screen.findByText("That coupon code isn't valid.")).toBeInTheDocument();
    expect(screen.getByLabelText("Coupon code")).toHaveValue("NOPE");
  });

  it("starts checkout", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Start free trial" }));
    expect(redirectTo).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });

  it("shows the founding line, without a spots-left count, while it's offered", () => {
    renderPage();
    expect(screen.getByText(/founding price/i)).toBeInTheDocument();
    expect(screen.queryByText(/spots left/)).toBeNull();
  });

  it("hides founding line when the founding price is gone", () => {
    billingConfig = config(false);
    renderPage();
    expect(screen.queryByText(/founding/i)).toBeNull();
    expect(screen.getByText(/\$7\.99\/mo/)).toBeInTheDocument();
  });

  it("does not promise a trial to a returning user", () => {
    user = makeUser({ subscription_status: "canceled", trial_ends_at: "2026-11-01T00:00:00Z" });
    renderPage();
    expect(document.body.textContent).not.toMatch(/free trial/i);
    expect(screen.getByText(/billed today/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resubscribe" })).toBeInTheDocument();
  });
});

describe("StartTrialPage errors", () => {
  beforeEach(() => {
    billingConfig = config(true);
    user = makeUser({ subscription_status: null });
    vi.mocked(api.startCheckout).mockReset();
  });

  it("shows checkout errors, generic or not", async () => {
    vi.mocked(api.startCheckout).mockRejectedValueOnce(new Error("Stripe is down")).mockRejectedValueOnce("x");
    renderPage();
    const start = screen.getByRole("button", { name: "Start free trial" });
    await userEvent.click(start);
    expect(await screen.findByText("Stripe is down")).toBeInTheDocument();
    await userEvent.click(start);
    expect(await screen.findByText("Couldn't open checkout. Please try again.")).toBeInTheDocument();
  });

  it("shows checkout errors to a returning user, at the standard price", async () => {
    billingConfig = config(false);
    user = makeUser({ subscription_status: "canceled", trial_ends_at: "2026-01-01T00:00:00Z" });
    vi.mocked(api.startCheckout).mockRejectedValue(new Error("Card declined"));
    renderPage();
    expect(screen.getByText("$7.99/mo")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Resubscribe" }));
    expect(await screen.findByText("Card declined")).toBeInTheDocument();
  });
});
