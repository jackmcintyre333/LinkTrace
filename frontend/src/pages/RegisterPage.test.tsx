import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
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

const config = (founding_remaining: number): BillingConfig => ({
  enabled: true,
  founding_limit: 1000,
  founding_remaining,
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
    billingConfig = config(900);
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

  it("explains the card step and founding price", () => {
    renderPage();
    expect(screen.getByText(/you'll add a card/i)).toHaveTextContent(
      "Next, you'll add a card. You won't be charged until your 14-day trial ends, then $5/mo founding price (normally $8). Cancel anytime.",
    );
  });

  it("quotes the regular price once founding spots are gone", () => {
    billingConfig = config(0);
    renderPage();
    expect(screen.getByText(/you'll add a card/i)).toHaveTextContent("then $8/mo. Cancel anytime.");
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
