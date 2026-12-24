import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { EmailLinkPage } from "./EmailLinkPage";

vi.mock("../api/client", () => ({
  api: { confirmEmailReminders: vi.fn(), unsubscribeEmailRemindersByLink: vi.fn() },
}));

function renderPage(action: "confirm" | "unsubscribe", query = "?token=abc") {
  render(
    <MemoryRouter initialEntries={[`/x${query}`]}>
      <EmailLinkPage action={action} />
    </MemoryRouter>,
  );
}

describe("EmailLinkPage", () => {
  beforeEach(() => {
    vi.mocked(api.confirmEmailReminders).mockReset().mockResolvedValue({} as never);
    vi.mocked(api.unsubscribeEmailRemindersByLink).mockReset().mockResolvedValue(undefined);
  });

  it("confirms reminder emails", async () => {
    renderPage("confirm");
    expect(screen.getByText("Confirming your reminder emails…")).toBeInTheDocument();
    expect(await screen.findByText(/You're all set/)).toBeInTheDocument();
    expect(api.confirmEmailReminders).toHaveBeenCalledWith("abc");
  });

  it("unsubscribes by link", async () => {
    renderPage("unsubscribe");
    expect(await screen.findByText(/Reminder emails are off/)).toBeInTheDocument();
    expect(api.unsubscribeEmailRemindersByLink).toHaveBeenCalledWith("abc");
  });

  it("says when the link is bad", async () => {
    vi.mocked(api.confirmEmailReminders).mockRejectedValue(new Error("bad"));
    renderPage("confirm");
    expect(await screen.findByText(/invalid or has expired/)).toBeInTheDocument();
  });

  it("fails straight away without a token", () => {
    renderPage("unsubscribe", "");
    expect(screen.getByText(/This unsubscribe link is invalid/)).toBeInTheDocument();
    expect(api.unsubscribeEmailRemindersByLink).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Go to Settings" })).toHaveAttribute("href", "/settings");
  });
});
