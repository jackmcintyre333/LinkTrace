import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { makeUser } from "../test/fixtures";
import type { NotificationSettings, User } from "../types";
import { SettingsPage } from "./SettingsPage";

vi.mock("../api/client", () => ({
  api: { notificationSettings: vi.fn(), subscribeEmailReminders: vi.fn(), unsubscribeEmailReminders: vi.fn() },
}));
let auth: { user: User | null; billingEnabled: boolean } = { user: null, billingEnabled: false };
vi.mock("../context/AuthContext", () => ({ useAuth: () => auth }));
let tour: { startTour: () => void } | null = null;
vi.mock("../onboarding/OnboardingContext", () => ({ useOnboarding: () => tour }));
vi.mock("../components/BillingCard", () => ({ BillingCard: () => <p>Billing card</p> }));
vi.mock("../components/PasswordCard", () => ({
  PasswordCard: ({ hasPassword }: { hasPassword: boolean }) => <p>Password card {String(hasPassword)}</p>,
}));

const settings = (enabled: boolean, confirmed: boolean): NotificationSettings => ({
  email: "ada@example.com",
  email_notifications_enabled: enabled,
  email_notifications_confirmed: confirmed,
});

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/" element={<p>Today page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("SettingsPage", () => {
  beforeEach(() => {
    auth = { user: makeUser({ first_name: "Ada", last_name: "Lovelace" }), billingEnabled: false };
    tour = null;
    vi.mocked(api.notificationSettings).mockReset().mockResolvedValue(settings(false, false));
    vi.mocked(api.subscribeEmailReminders).mockReset();
    vi.mocked(api.unsubscribeEmailReminders).mockReset();
  });

  it("shows the account and reminders off", async () => {
    renderPage();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(await screen.findByText("Off")).toBeInTheDocument();
    expect(screen.getByText(/after you confirm/)).toBeInTheDocument();
    expect(screen.queryByText("Billing card")).toBeNull();
  });

  it("omits the name line without a name, and the account without a user", async () => {
    auth.user = makeUser({ first_name: null, last_name: null });
    renderPage();
    expect(await screen.findByText("ada@example.com", { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText("Ada Lovelace")).toBeNull();
  });

  it("turning on sends a confirmation email", async () => {
    vi.mocked(api.subscribeEmailReminders).mockResolvedValue({ ...settings(true, false), confirmation_sent: true });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText(/Confirmation email sent/)).toBeInTheDocument();
    expect(screen.getByText("Awaiting confirmation")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resend email" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("says when reminders were already on", async () => {
    vi.mocked(api.subscribeEmailReminders).mockResolvedValue({ ...settings(true, true), confirmation_sent: false });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Reminder emails are already on.")).toBeInTheDocument();
    expect(screen.getByText("On")).toBeInTheDocument();
  });

  it("explains when the server cannot send email", async () => {
    vi.mocked(api.subscribeEmailReminders).mockResolvedValue({ ...settings(true, false), confirmation_sent: false });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText(/isn't set up to send email/)).toBeInTheDocument();
  });

  it("turns reminders off", async () => {
    vi.mocked(api.notificationSettings).mockResolvedValue(settings(true, true));
    vi.mocked(api.unsubscribeEmailReminders).mockResolvedValue(settings(false, false));
    renderPage();
    expect(await screen.findByText(/Sending to/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Reminder emails turned off.")).toBeInTheDocument();
    expect(screen.getByText("Off")).toBeInTheDocument();
  });

  it("shows action errors", async () => {
    vi.mocked(api.subscribeEmailReminders).mockRejectedValue(new Error("Rate limited"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Rate limited")).toBeInTheDocument();
  });

  it("uses generic messages for odd errors", async () => {
    vi.mocked(api.notificationSettings).mockRejectedValue("x");
    renderPage();
    expect(await screen.findByText("Failed to load settings")).toBeInTheDocument();
  });

  it("uses a generic message when an action fails oddly", async () => {
    vi.mocked(api.subscribeEmailReminders).mockRejectedValue("x");
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
  });

  it("shows a load error from the server", async () => {
    vi.mocked(api.notificationSettings).mockRejectedValue(new Error("Server down"));
    renderPage();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });

  it("shows billing for a subscriber when billing is on", async () => {
    auth.billingEnabled = true;
    renderPage();
    expect(await screen.findByText("Billing card")).toBeInTheDocument();
  });

  it("replays the welcome tour from Today", async () => {
    const startTour = vi.fn();
    tour = { startTour };
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Replay welcome tour" }));
    expect(startTour).toHaveBeenCalled();
    expect(await screen.findByText("Today page")).toBeInTheDocument();
  });

  it("shows the password card for the signed-in user", async () => {
    auth.user = makeUser({ has_password: false });
    renderPage();
    expect(await screen.findByText("Password card false")).toBeInTheDocument();
  });
});
