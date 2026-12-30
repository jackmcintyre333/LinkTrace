import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { api } from "../api/client";
import { AuthProvider } from "../context/AuthContext";
import type { User } from "../types";
import { STORAGE_KEY, tourTiming } from "./OnboardingContext";
import type { StepId } from "./steps";

vi.mock("driver.js", () => import("../test/fakeDriver"));

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: {
      me: vi.fn(),
      completeOnboarding: vi.fn(),
      listConnections: vi.fn(),
      upcomingReminders: vi.fn(),
      notificationSettings: vi.fn(),
      createConnection: vi.fn(),
      enrichLinkedIn: vi.fn(),
      getConnection: vi.fn(() => new Promise(() => {})),
      listInteractions: vi.fn(() => new Promise(() => {})),
    },
  };
});

const me = vi.mocked(api.me);
const completeOnboarding = vi.mocked(api.completeOnboarding);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    email: "ada@example.com",
    first_name: "Ada",
    last_name: null,
    onboarding_completed_at: null,
    subscription_status: "trialing",
    trial_ends_at: null,
    current_period_end: null,
    cancel_at_period_end: false,
    has_password: true,
    is_founding_member: false,
    ...overrides,
  };
}

let location = "";
function LocationSpy() {
  location = useLocation().pathname;
  return null;
}

function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
        <LocationSpy />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function saveStep(stepId: StepId, stepIndex = 0) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ active: true, stepIndex, stepId, userId: "u1" }));
}

// Only the tour popover's title: pages reuse some of the same words as headings
// ("How to reach them", "Bring in a spreadsheet"), which would match too early.
const popoverTitle = (name: string) =>
  waitFor(() => {
    const title = screen.getAllByRole("heading", { name }).find((h) => h.closest(".driver-popover"));
    if (!title) throw new Error(`No tour popover titled "${name}"`);
    return title;
  });

beforeEach(() => {
  sessionStorage.clear();
  tourTiming.pageChangeMs = 0;
  vi.mocked(api.listConnections).mockResolvedValue([]);
  vi.mocked(api.upcomingReminders).mockResolvedValue([]);
  vi.mocked(api.notificationSettings).mockResolvedValue({
    email: "ada@example.com",
    email_notifications_enabled: false,
    email_notifications_confirmed: false,
  } as Awaited<ReturnType<typeof api.notificationSettings>>);
  completeOnboarding.mockResolvedValue(makeUser({ onboarding_completed_at: "2026-12-21T10:00:00Z" }));
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("onboarding tour", () => {
  it("opens the welcome modal for someone who hasn't seen it", async () => {
    me.mockResolvedValue(makeUser());
    renderApp();
    expect(await screen.findByRole("heading", { name: "A home for the people you know." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start tour" })).toBeInTheDocument();
  });

  it("stays out of the way once it's been done", async () => {
    me.mockResolvedValue(makeUser({ onboarding_completed_at: "2026-12-01T10:00:00Z" }));
    renderApp();
    await screen.findByText("No one here yet");
    expect(screen.queryByRole("button", { name: "Start tour" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("records Skip for now as skipped at step 0", async () => {
    me.mockResolvedValue(makeUser());
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "Skip for now" }));
    expect(completeOnboarding).toHaveBeenCalledWith("skipped", 0);
    expect(screen.queryByRole("button", { name: "Start tour" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("records the step when skipped partway through", async () => {
    me.mockResolvedValue(makeUser());
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "Start tour" }));
    expect(await popoverTitle("Today")).toBeInTheDocument();
    expect(screen.queryByText("1 of 19")).not.toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Tour progress" })).toHaveAttribute("aria-valuenow", "5");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("What's on Today")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Skip tour" }));
    expect(completeOnboarding).toHaveBeenCalledWith("skipped", 2);
    expect(screen.queryByRole("heading", { name: "What's on Today" })).not.toBeInTheDocument();
  });

  it("treats Esc as skipping", async () => {
    me.mockResolvedValue(makeUser());
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "Start tour" }));
    await popoverTitle("Today");
    await userEvent.keyboard("{Escape}");
    expect(completeOnboarding).toHaveBeenCalledWith("skipped", 1);
  });

  it("resumes at the saved step after a refresh", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("import", 5);
    renderApp("/");
    expect(await popoverTitle("Bring in a spreadsheet")).toBeInTheDocument();
    expect(location).toBe("/connections/import");
    expect(screen.queryByRole("button", { name: "Start tour" })).not.toBeInTheDocument();
  });

  it("replays from Settings even when already done", async () => {
    me.mockResolvedValue(makeUser({ onboarding_completed_at: "2026-12-01T10:00:00Z" }));
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Replay welcome tour" }));
    expect(await screen.findByRole("button", { name: "Start tour" })).toBeInTheDocument();
    expect(location).toBe("/");
    await userEvent.click(screen.getByRole("button", { name: "Start tour" }));
    expect(await popoverTitle("Today")).toBeInTheDocument();
  });

  it("won't leave the name step without a name", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("form-name");
    renderApp("/connections/new");
    await popoverTitle("Who are they?");
    expect(screen.getByText("To save someone you need at least a name.")).toBeInTheDocument();
    expect(screen.getByText("Add a first or last name to continue.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    await userEvent.type(screen.getByLabelText("First name"), "Grace");
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeEnabled());
    expect(screen.queryByText("Add a first or last name to continue.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("What do they do?")).toBeInTheDocument();
  });

  it("lets optional steps go on with Next, empty or not", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("form-contact");
    renderApp("/connections/new");
    await popoverTitle("How to reach them");
    expect(screen.queryByRole("button", { name: "Skip" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("Where do things stand?")).toBeInTheDocument();
  });

  it("points at the sidebar before each tab's details", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("import", 7);
    renderApp("/connections/import");
    await popoverTitle("Bring in a spreadsheet");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("Settings")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("Get a nudge by email")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("Add person")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("Let's add your first person")).toBeInTheDocument();
  });

  it("labels each popover with its tab", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("import", 5);
    renderApp("/connections/import");
    await popoverTitle("Bring in a spreadsheet");
    await waitFor(() => expect(document.querySelector(".lt-tour-section")?.textContent).toBe("Import"));
  });

  it("shows a People → Import card when switching tabs", async () => {
    tourTiming.pageChangeMs = 300;
    me.mockResolvedValue(makeUser());
    saveStep("people-filters", 4);
    renderApp("/connections");
    await popoverTitle("Filter by where things stand");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Moving from People to Import")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Import" })).not.toBeInTheDocument();
    expect(await popoverTitle("Import")).toBeInTheDocument();
    expect(document.querySelector('[data-tour="nav-import"]')).toBeInTheDocument();
    expect(location).toBe("/connections/import");
    await waitFor(() => expect(screen.queryByText("Moving from People to Import")).not.toBeInTheDocument());
  });

  it("asks about the first interaction and follow-up only for Connected people", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("form-status");
    renderApp("/connections/new");
    await popoverTitle("Where do things stand?");
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("Your first interaction")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("When to check back in")).toBeInTheDocument();
    expect(screen.getByText(/in your inbox if reminder emails are on/)).toBeInTheDocument();
  });

  it("goes straight to How you met when not Connected", async () => {
    me.mockResolvedValue(makeUser());
    saveStep("form-status");
    renderApp("/connections/new");
    await popoverTitle("Where do things stand?");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await popoverTitle("How you met")).toBeInTheDocument();
  });

  it("finishes after the first person is saved", async () => {
    me.mockResolvedValue(makeUser());
    vi.mocked(api.createConnection).mockResolvedValue({ id: "c9" } as Awaited<ReturnType<typeof api.createConnection>>);
    saveStep("form-submit");
    renderApp("/connections/new");
    await popoverTitle("Add them to LinkTrace");
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("First name"), "Grace");
    await userEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(await popoverTitle("You're all set")).toBeInTheDocument();
    await waitFor(() => expect(location).toBe("/connections/c9"));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(completeOnboarding).toHaveBeenCalledWith("completed", 19);
  });

  it("stays on the submit step when saving fails", async () => {
    me.mockResolvedValue(makeUser());
    vi.mocked(api.createConnection).mockRejectedValue(new Error("Server said no"));
    saveStep("form-submit");
    renderApp("/connections/new");
    await popoverTitle("Add them to LinkTrace");
    await userEvent.type(screen.getByLabelText("First name"), "Grace");
    await userEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(await screen.findByText("Server said no")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add them to LinkTrace" })).toBeInTheDocument();
    expect(location).toBe("/connections/new");
  });
});
