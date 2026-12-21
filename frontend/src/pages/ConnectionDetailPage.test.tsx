import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { makeConnection } from "../test/fixtures";
import type { Interaction, InteractionCreate } from "../types";
import { ConnectionDetailPage } from "./ConnectionDetailPage";

vi.mock("../api/client", () => ({
  api: {
    getConnection: vi.fn(),
    listInteractions: vi.fn(),
    createInteraction: vi.fn(),
    updateInteraction: vi.fn(),
    deleteInteraction: vi.fn(),
    updateConnection: vi.fn(),
    deleteConnection: vi.fn(),
  },
}));

// The real form is covered by its own tests; this stub exposes the props the page passes.
vi.mock("../components/InteractionForm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../components/InteractionForm")>()),
  InteractionForm: (props: {
    onSubmit: (data: InteractionCreate) => Promise<void>;
    initial?: Interaction;
    onCancel?: () => void;
    personFirstName?: string;
    willConnect?: boolean;
  }) => (
    <div data-testid={props.initial ? "edit-form" : "log-form"}>
      {props.willConnect && <p>Logging this marks {props.personFirstName} as connected.</p>}
      <input aria-label="interaction-type-stub" />
      <button
        type="button"
        onClick={() =>
          void props.onSubmit({
            interaction_type: "call",
            outreach_method: "Phone",
            message: "Edited",
            interaction_date: "2026-08-01T12:00:00.000Z",
          })
        }
      >
        Submit stub
      </button>
    </div>
  ),
}));

const mocked = vi.mocked(api);

function makeInteraction(overrides: Partial<Interaction>): Interaction {
  return {
    id: "i1",
    connection_id: "c1",
    interaction_type: "call",
    direction: "outbound",
    outreach_method: null,
    message: null,
    interaction_date: "2026-06-01T12:00:00Z",
    followup_reminder_date: null,
    status_from: null,
    status_to: null,
    created_at: "2026-06-01T12:00:00Z",
    ...overrides,
  };
}

const added = makeInteraction({
  id: "added",
  interaction_type: "status_change",
  status_to: "pending",
  interaction_date: "2026-05-01T12:00:00Z",
});
const email = makeInteraction({
  id: "email",
  interaction_type: "email",
  message: "Sent intro",
  status_from: "pending",
  status_to: "connected",
  interaction_date: "2026-06-01T12:00:00Z",
});
const meeting = makeInteraction({
  id: "meeting",
  interaction_type: "meeting",
  message: "Coffee chat",
  interaction_date: "2026-07-01T12:00:00Z",
});

function Location() {
  const loc = useLocation();
  return <p data-testid="location">{loc.pathname + loc.search}</p>;
}

function renderPage(path = "/connections/c1") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/connections/:id"
          element={
            <>
              <ConnectionDetailPage />
              <Location />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const detail = () => screen.getByRole("region", { name: /^(Email|Meeting|Added|Status|Call)/ });
const pressed = () => screen.getAllByRole("button", { pressed: true });

describe("ConnectionDetailPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocked.getConnection.mockReset().mockResolvedValue(makeConnection());
    // API order: newest first.
    mocked.listInteractions.mockReset().mockResolvedValue([meeting, email, added]);
    mocked.deleteInteraction.mockReset().mockResolvedValue(undefined);
    mocked.updateInteraction.mockReset().mockResolvedValue(meeting);
    mocked.createInteraction.mockReset().mockResolvedValue(meeting);
  });

  it("shows the timeline oldest to newest and selects the newest", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: /Interactions/ });
    const buttons = within(list)
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-pressed"));
    expect(buttons.map((b) => b.textContent?.match(/^(Added|Email|Meeting)/)?.[1])).toEqual(["Added", "Email", "Meeting"]);
    expect(pressed()).toHaveLength(1);
    expect(pressed()[0]).toHaveTextContent("Meeting");
    expect(detail()).toHaveTextContent("Coffee chat");
  });

  it("opens the deep-linked interaction and keeps selection in the URL", async () => {
    renderPage("/connections/c1?interaction=email");
    await screen.findByRole("list", { name: /Interactions/ });
    expect(pressed()[0]).toHaveTextContent("Email");
    expect(detail()).toHaveTextContent("Sent intro");
    expect(detail()).toHaveTextContent(/Pending\s*→\s*to Connected/);

    await userEvent.click(screen.getByRole("button", { name: /^Added/ }));
    expect(screen.getByTestId("location")).toHaveTextContent("/connections/c1?interaction=added");
  });

  it("has no Edit or Delete for system entries", async () => {
    renderPage("/connections/c1?interaction=added");
    await screen.findByRole("list", { name: /Interactions/ });
    const panel = detail();
    expect(panel).toHaveTextContent("Added to your network");
    expect(within(panel).queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("deletes after confirming, reloads and selects the newest", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage("/connections/c1?interaction=email");
    await screen.findByRole("list", { name: /Interactions/ });
    mocked.listInteractions.mockResolvedValue([meeting, added]);

    await userEvent.click(within(detail()).getByRole("button", { name: /Delete/ }));
    expect(mocked.deleteInteraction).toHaveBeenCalledWith("c1", "email");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Email/ })).not.toBeInTheDocument());
    expect(pressed()[0]).toHaveTextContent("Meeting");
    // Router navigation is a transition, so the URL may settle a tick later.
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/connections\/c1$/));
  });

  it("shows the API error when a delete is refused", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mocked.deleteInteraction.mockRejectedValue(new Error("System entries can't be deleted"));
    renderPage("/connections/c1?interaction=email");
    await screen.findByRole("list", { name: /Interactions/ });
    await userEvent.click(within(detail()).getByRole("button", { name: /Delete/ }));
    expect(await screen.findByText("System entries can't be deleted")).toBeInTheDocument();
  });

  it("edits inline and reloads", async () => {
    renderPage("/connections/c1?interaction=meeting");
    await screen.findByRole("list", { name: /Interactions/ });
    await userEvent.click(within(detail()).getByRole("button", { name: /Edit/ }));
    const form = screen.getByTestId("edit-form");
    await userEvent.click(within(form).getByRole("button", { name: "Submit stub" }));
    expect(mocked.updateInteraction).toHaveBeenCalledWith("c1", "meeting", {
      interaction_type: "call",
      outreach_method: "Phone",
      message: "Edited",
      interaction_date: "2026-08-01T12:00:00.000Z",
    });
    await waitFor(() => expect(mocked.listInteractions).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("edit-form")).not.toBeInTheDocument();
  });

  it("shows the follow-up card for connected people", async () => {
    renderPage();
    expect(await screen.findByRole("region", { name: "Next follow-up" })).toBeInTheDocument();
    expect(screen.queryByText(/Log an interaction to connect/)).not.toBeInTheDocument();
  });

  it.each(["not_connected", "pending", "unknown"] as const)(
    "hides the follow-up card and prompts to connect when %s",
    async (status) => {
      mocked.getConnection.mockResolvedValue(makeConnection({ status }));
      renderPage();
      expect(
        await screen.findByText("Log an interaction to connect with Ada and schedule a follow-up"),
      ).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Next follow-up" })).not.toBeInTheDocument();
      expect(screen.getByText("Logging this marks Ada as connected.")).toBeInTheDocument();
    },
  );

  it("shows Notes with its subtext", async () => {
    renderPage();
    expect(await screen.findByText("Save details about the person")).toBeInTheDocument();
    expect(screen.getByText("Met at a conference")).toBeInTheDocument();
  });

  it("leaves notes to the gaps box when they're missing", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ notes_summary: null, missing_fields: ["notes_summary"] }));
    renderPage();
    expect(await screen.findByText("A few gaps")).toBeInTheDocument();
    expect(screen.queryByText("Save details about the person")).not.toBeInTheDocument();
  });

  it("Log end cap focuses the log form", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Log" }));
    expect(screen.getByLabelText("interaction-type-stub")).toHaveFocus();
  });

  it("logging selects the new interaction", async () => {
    renderPage("/connections/c1?interaction=added");
    await screen.findByRole("list", { name: /Interactions/ });
    const logged = makeInteraction({ id: "new", interaction_type: "call", interaction_date: "2026-12-01T12:00:00Z" });
    mocked.listInteractions.mockResolvedValue([logged, meeting, email, added]);
    await userEvent.click(within(screen.getByTestId("log-form")).getByRole("button", { name: "Submit stub" }));
    await waitFor(() => expect(pressed()[0]).toHaveTextContent("Call"));
    expect(mocked.createInteraction).toHaveBeenCalledWith("c1", expect.objectContaining({ interaction_type: "call" }));
  });
});
