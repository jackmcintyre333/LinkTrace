import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { freezeTime, makeConnection, makeUser } from "../test/fixtures";
import type { ReminderItem } from "../types";
import { DashboardPage } from "./DashboardPage";

vi.mock("../api/client", () => ({ api: { listConnections: vi.fn(), upcomingReminders: vi.fn() } }));
let user = makeUser();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user }) }));

const reminder = (overrides: Partial<ReminderItem> = {}): ReminderItem => ({
  connection_id: "r1",
  first_name: "Grace",
  last_name: "Hopper",
  linkedin_url: null,
  next_followup_at: "2027-01-15T09:00:00",
  notes_summary: "Navy",
  ...overrides,
});

function renderPage() {
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

describe("DashboardPage", () => {
  freezeTime();

  beforeEach(() => {
    user = makeUser({ first_name: "Ada" });
    vi.mocked(api.listConnections).mockReset().mockResolvedValue([]);
    vi.mocked(api.upcomingReminders).mockReset().mockResolvedValue([]);
  });

  it("greets a new user and offers ways to add people", async () => {
    renderPage();
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Good afternoon, Ada.");
    expect(screen.getByText("Let's add your first person.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Import a sheet/ })).toHaveAttribute("href", "/connections/import");
  });

  it("leaves the name off when there is none", async () => {
    user = makeUser({ first_name: null });
    renderPage();
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/^Good afternoon\.$/);
  });

  it("shows a load error", async () => {
    vi.mocked(api.listConnections).mockRejectedValue(new Error("Server down"));
    renderPage();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });

  it("uses a generic message for odd errors", async () => {
    vi.mocked(api.listConnections).mockRejectedValue("x");
    renderPage();
    expect(await screen.findByText("Failed to load dashboard")).toBeInTheDocument();
  });

  it("lists who is due, who is coming up, and the network's shape", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([
      makeConnection({ id: "r1", first_name: "Grace", last_name: "Hopper", next_followup_at: "2027-01-15T09:00:00" }),
      makeConnection({
        id: "c2",
        first_name: "Alan",
        last_name: "Turing",
        job_title: "Codebreaker",
        company: "Bletchley",
        next_followup_at: "2027-01-25T09:00:00",
        updated_at: "2027-01-10T00:00:00Z",
      }),
      makeConnection({
        id: "c3",
        first_name: "Far",
        last_name: "Future",
        status: "pending",
        next_followup_at: "2027-06-01T09:00:00",
        missing_fields: ["linkedin_url"],
      }),
      makeConnection({ id: "c4", first_name: "Not", last_name: "Yet", status: "not_connected" }),
    ]);
    vi.mocked(api.upcomingReminders).mockResolvedValue([
      reminder(),
      reminder({ connection_id: "r2", first_name: "Late", last_name: "One", notes_summary: null, next_followup_at: "2027-01-10T09:00:00" }),
      reminder({ connection_id: "r3", first_name: "Soon", last_name: "Ish", next_followup_at: "2027-01-18T09:00:00" }),
    ]);
    renderPage();

    const due = await screen.findByRole("region", { name: /Reach out/ });
    expect(within(due).getByText("Due today")).toBeInTheDocument();
    expect(within(due).getByText("No notes yet")).toBeInTheDocument();
    expect(within(due).getByText(/^Due 5 days ago$/)).toBeInTheDocument();
    expect(within(due).getByText("in 3 days")).toBeInTheDocument();
    expect(screen.getByText(/3 people are due a follow-up\. 1 profile has gaps to fill\./)).toBeInTheDocument();

    // Grace is due, so she is not repeated under "Coming up"; the far-off one is beyond 30 days.
    const soon = screen.getByRole("region", { name: /Coming up/ });
    expect(within(soon).getByText("Alan Turing")).toBeInTheDocument();
    expect(within(soon).getByText("Codebreaker at Bletchley")).toBeInTheDocument();
    expect(within(soon).queryByText("Grace Hopper")).toBeNull();
    expect(within(soon).queryByText("Far Future")).toBeNull();

    expect(screen.getByRole("progressbar", { name: "Profiles complete" })).toHaveAttribute("aria-valuenow", "75");
    expect(screen.getByText(/is missing a status/)).toBeInTheDocument();

    const shape = screen.getByRole("region", { name: "Your network" });
    expect(within(shape).getByText("4")).toBeInTheDocument();
    expect(within(shape).getByText("people")).toBeInTheDocument();

    const recent = screen.getByRole("region", { name: "Recently updated" });
    expect(within(recent).getAllByRole("link")[0]).toHaveTextContent("Alan Turing");
    expect(within(recent).getByRole("link", { name: "People" })).toHaveAttribute("href", "/connections");
    expect(within(recent).queryByRole("link", { name: "Everyone" })).not.toBeInTheDocument();
  });

  it("says when nobody is due", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([
      makeConnection({ missing_fields: ["company"] }),
      makeConnection({ id: "c2", missing_fields: ["company"] }),
    ]);
    renderPage();
    expect(await screen.findByText(/Nobody is waiting on you/)).toBeInTheDocument();
    expect(screen.getByText(/You're all caught up on follow-ups\. 2 profiles have gaps to fill\./)).toBeInTheDocument();
    expect(screen.getByText(/are missing a status/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Coming up/ })).toBeNull();
  });

  it("uses the singular for one person", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([makeConnection()]);
    renderPage();
    const shape = await screen.findByRole("region", { name: "Your network" });
    expect(within(shape).getByText("person")).toBeInTheDocument();
  });
});
