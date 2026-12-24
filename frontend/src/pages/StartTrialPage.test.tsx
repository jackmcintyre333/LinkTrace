import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { redirectTo } from "../lib/redirect";
import type { BillingConfig } from "../types";
import { StartTrialPage } from "./StartTrialPage";

let billingConfig: BillingConfig;
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ billingConfig, logout: vi.fn() }) }));
vi.mock("../api/client", () => ({ api: { startCheckout: vi.fn() } }));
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
      <StartTrialPage />
    </MemoryRouter>,
  );
}

describe("StartTrialPage", () => {
  beforeEach(() => {
    vi.mocked(api.startCheckout).mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    billingConfig = config(10);
  });

  it("starts checkout", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Start free trial" }));
    expect(redirectTo).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });

  it("shows the founding line while spots remain", () => {
    renderPage();
    expect(screen.getByText(/founding price/i)).toBeInTheDocument();
  });

  it("hides founding line when founding_remaining is 0", () => {
    billingConfig = config(0);
    renderPage();
    expect(screen.queryByText(/founding/i)).toBeNull();
    expect(screen.getByText(/\$8\/mo/)).toBeInTheDocument();
  });
});
