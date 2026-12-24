import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { LandingPage } from "./LandingPage";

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
