import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { readStashedCoupon } from "../lib/coupon";
import { redirectTo } from "../lib/redirect";
import type { BillingConfig } from "../types";
import { RegisterPage } from "./RegisterPage";

const register = vi.fn();
let billingConfig: BillingConfig | null = null;

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ register, billingConfig, billingEnabled: billingConfig?.enabled ?? false }),
}));
vi.mock("../api/client", () => ({
  api: { startCheckout: vi.fn(), authConfig: vi.fn().mockResolvedValue({ google_client_id: null }) },
}));
vi.mock("../lib/redirect", () => ({ redirectTo: vi.fn() }));

const config = (founding_available: boolean): BillingConfig => ({
  enabled: true,
  founding_available,
  trial_days: 14,
});

function renderPage() {
  return render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>,
  );
}

describe("RegisterPage", () => {
  beforeEach(() => {
    register.mockReset().mockResolvedValue(undefined);
    vi.mocked(api.startCheckout).mockReset().mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    vi.mocked(redirectTo).mockReset();
    billingConfig = config(true);
    sessionStorage.clear();
  });

  async function signUp(coupon?: string) {
    await userEvent.type(screen.getByLabelText(/email/i), "new@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "Securepass123!");
    if (coupon) {
      await userEvent.click(screen.getByRole("button", { name: "Have a coupon code?" }));
      await userEvent.type(screen.getByLabelText("Coupon code"), coupon);
    }
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }));
  }

  it("sends a coupon code to checkout", async () => {
    renderPage();
    await signUp(" FRIEND ");
    expect(api.startCheckout).toHaveBeenCalledWith("FRIEND");
    expect(redirectTo).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });

  it("checks out without a coupon when none is given", async () => {
    renderPage();
    await signUp();
    expect(api.startCheckout).toHaveBeenCalledWith(undefined);
  });

  it("hands a refused coupon to the start-trial page", async () => {
    vi.mocked(api.startCheckout).mockRejectedValue(new Error("That coupon code isn't valid."));
    renderPage();
    await signUp("NOPE");
    expect(readStashedCoupon()).toEqual({ code: "NOPE", error: "That coupon code isn't valid." });
  });

  it("hides the coupon link when billing is off", () => {
    billingConfig = null;
    renderPage();
    expect(screen.queryByRole("button", { name: "Have a coupon code?" })).toBeNull();
  });

  it("asks only for email and password", () => {
    renderPage();
    expect(screen.queryByLabelText(/first name/i)).toBeNull();
    expect(screen.queryByLabelText(/last name/i)).toBeNull();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start free trial/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/ledger/i);
  });

  it("redirects to checkout url after creating the account", async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/email/i), "new@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "Securepass123!");
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }));
    expect(register).toHaveBeenCalledWith("new@example.com", "Securepass123!");
    expect(api.startCheckout).toHaveBeenCalled();
    expect(redirectTo).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });

  it("says a card is required and the trial can be cancelled anytime", () => {
    renderPage();
    expect(screen.getByText("14 days free, card required. Cancel anytime in two clicks.")).toBeInTheDocument();
    expect(screen.getByText("Cancel anytime")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/add a card|charged|\$4\.99\/mo/i);
  });

  it("hides the card and cancel notes when billing is off", () => {
    billingConfig = null;
    renderPage();
    expect(document.body.textContent).not.toMatch(/card required/i);
    expect(screen.queryByText("Cancel anytime")).toBeNull();
  });

  it("blocks a weak password and says what is missing", async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/email/i), "new@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "password1");
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }));
    expect(register).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/password/i)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/an uppercase letter/i)).toHaveTextContent("(not met)");
    expect(screen.getByText(/a number/i)).toHaveTextContent("(met)");
  });

  it("skips checkout when billing is off", async () => {
    billingConfig = null;
    renderPage();
    await userEvent.type(screen.getByLabelText(/email/i), "new@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "Securepass123!");
    await userEvent.click(screen.getByRole("button", { name: /start free trial/i }));
    expect(register).toHaveBeenCalled();
    expect(api.startCheckout).not.toHaveBeenCalled();
  });
});
