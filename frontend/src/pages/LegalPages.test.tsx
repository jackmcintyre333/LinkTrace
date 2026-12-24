import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { CONTACT_EMAIL } from "../lib/pricing";
import { PrivacyPage } from "./PrivacyPage";
import { TermsPage } from "./TermsPage";

describe.each([
  ["Privacy Policy", PrivacyPage],
  ["Terms of Service", TermsPage],
])("%s", (title, Page) => {
  it("renders with a heading, a sign-up link and a contact address", () => {
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText(/Last updated/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start free trial" })).toHaveAttribute("href", "/register");
    expect(screen.getAllByRole("link", { name: CONTACT_EMAIL })[0]).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
  });
});
