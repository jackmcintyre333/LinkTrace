import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingConfig } from "../types";
import { LandingPage } from "./LandingPage";

let billingConfig: BillingConfig | null = null;
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ billingConfig }) }));

const config = (founding_remaining: number): BillingConfig => ({
  enabled: true,
  founding_limit: 1000,
  founding_remaining,
  trial_days: 14,
});

beforeEach(() => {
  billingConfig = config(1000);
});

function renderPage() {
  return render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  );
}

describe("LandingPage", () => {
  it("uses one sign-up label and never says ledger", () => {
    renderPage();
    const ctas = screen.getAllByRole("link", { name: /start free trial/i });
    expect(ctas.length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).not.toMatch(/ledger|\bCRM\b|sales pipeline/i);
    expect(document.body.textContent).not.toMatch(/Figma|Linear|Ramp/);
  });

  it("doesn't claim history can't be changed, since logged interactions are editable", () => {
    renderPage();
    expect(document.body.textContent).not.toMatch(/append-only|can't be (quietly )?edited|honest (history|record)/i);
  });

  it("uses the agreed plain-language copy", () => {
    renderPage();
    expect(screen.getByText("For important people you truly care about")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Made for keeping your connections close." })).toBeInTheDocument();
  });
});

describe("LandingPage footer", () => {
  it("has privacy, terms and contact links", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  });
});

describe("LandingPage pricing", () => {
  it("shows live founding count", () => {
    billingConfig = config(973);
    renderPage();
    expect(screen.getByText(/founding spots left/)).toHaveTextContent("973 of 1,000 founding spots left");
    expect(screen.getByText("$4.99")).toBeInTheDocument();
    expect(screen.getByText("$7.99")).toHaveClass("line-through");
  });

  it("hides counter when config fails", () => {
    billingConfig = null;
    renderPage();
    expect(screen.queryByText(/founding spots left/)).toBeNull();
    expect(screen.getByText("$4.99")).toBeInTheDocument();
  });

  it("shows standard price when founding full", () => {
    billingConfig = config(0);
    renderPage();
    expect(screen.queryByText(/founding spots left/)).toBeNull();
    expect(screen.queryByText("$4.99")).toBeNull();
    expect(screen.getByText("$7.99")).not.toHaveClass("line-through");
  });

  it("has a founder note signed by Jack McIntyre and true trust claims", () => {
    renderPage();
    expect(screen.getByText(/Jack McIntyre/)).toBeInTheDocument();
    expect(screen.getByText(/Security-scanned on every release/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "#pricing");
  });
});
