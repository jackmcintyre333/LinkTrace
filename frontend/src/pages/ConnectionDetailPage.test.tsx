import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

let authUser: { first_name: string | null; last_name: string | null } | null = {
  first_name: "Ada",
  last_name: "Byron",
};
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: authUser }) }));

// The real form is covered by its own tests; this stub exposes the props the page passes.
vi.mock("../components/InteractionForm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../components/InteractionForm")>()),
  InteractionForm: (props: {
    onSubmit: (data: InteractionCreate) => Promise<void>;
    initial?: Interaction;
    onCancel?: () => void;
    personFirstName?: string;
    willConnect?: boolean;
    latestInteractionDay?: string;
    currentFollowup?: string | null;
  }) => (
    <div
      data-testid={props.initial ? "edit-form" : "log-form"}
      data-latest-day={props.latestInteractionDay ?? ""}
      data-current-followup={props.currentFollowup ?? ""}
    >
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
    renderPage("/connections/c1?interaction=email");
    await screen.findByRole("list", { name: /Interactions/ });
    mocked.listInteractions.mockResolvedValue([meeting, added]);

    await userEvent.click(within(detail()).getByRole("button", { name: /Delete/ }));
    const dialog = screen.getByRole("dialog", { name: "Delete this interaction?" });
    expect(dialog).toHaveTextContent("This cannot be undone.");
    expect(mocked.deleteInteraction).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(mocked.deleteInteraction).toHaveBeenCalledWith("c1", "email");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Email/ })).not.toBeInTheDocument());
    expect(pressed()[0]).toHaveTextContent("Meeting");
    // Router navigation is a transition, so the URL may settle a tick later.
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/connections\/c1$/));
  });

  it("keeps the interaction when the delete is cancelled", async () => {
    renderPage("/connections/c1?interaction=email");
    await screen.findByRole("list", { name: /Interactions/ });
    await userEvent.click(within(detail()).getByRole("button", { name: /Delete/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocked.deleteInteraction).not.toHaveBeenCalled();
    expect(detail()).toHaveTextContent("Sent intro");
  });

  it("shows the API error when a delete is refused", async () => {
    mocked.deleteInteraction.mockRejectedValue(new Error("System entries can't be deleted"));
    renderPage("/connections/c1?interaction=email");
    await screen.findByRole("list", { name: /Interactions/ });
    await userEvent.click(within(detail()).getByRole("button", { name: /Delete/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("System entries can't be deleted")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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

  it("shows general personal details as the last row of Details", async () => {
    renderPage();
    expect(await screen.findByText("General personal details")).toBeInTheDocument();
    expect(screen.getByText("Met at a conference")).toBeInTheDocument();
  });

  it("marks general personal details missing while the gaps box asks for them", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ notes_summary: null, missing_fields: ["notes_summary"] }));
    renderPage();
    expect(await screen.findByText("A few gaps")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add details" })).not.toBeInTheDocument();
  });

  it("keeps the gaps box below the timeline on wider screens", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ status: "unknown", missing_fields: ["status"] }));
    renderPage();
    const gaps = await screen.findByRole("region", { name: "A few gaps" });
    const timeline = screen.getByRole("region", { name: "Timeline" });
    expect(timeline.compareDocumentPosition(gaps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    mocked.createInteraction.mockResolvedValue(logged);
    mocked.listInteractions.mockResolvedValue([logged, meeting, email, added]);
    await userEvent.click(within(screen.getByTestId("log-form")).getByRole("button", { name: "Submit stub" }));
    await waitFor(() => expect(pressed()[0]).toHaveTextContent("Call"));
    expect(mocked.createInteraction).toHaveBeenCalledWith("c1", expect.objectContaining({ interaction_type: "call" }));
  });

  it("logging a backdated interaction selects it, not the newest entry", async () => {
    renderPage();
    await screen.findByRole("list", { name: /Interactions/ });
    const backdated = makeInteraction({ id: "old", interaction_type: "call", message: "Old call", interaction_date: "2026-05-15T12:00:00Z" });
    mocked.createInteraction.mockResolvedValue(backdated);
    mocked.listInteractions.mockResolvedValue([meeting, email, backdated, added]);
    await userEvent.click(within(screen.getByTestId("log-form")).getByRole("button", { name: "Submit stub" }));
    await waitFor(() => expect(pressed()[0]).toHaveTextContent("Call"));
    expect(detail()).toHaveTextContent("Old call");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/connections/c1?interaction=old"));
  });

  it("keeps an edited interaction selected after it stops being the newest", async () => {
    renderPage();
    await screen.findByRole("list", { name: /Interactions/ });
    const moved = { ...meeting, interaction_date: "2026-05-15T12:00:00Z" };
    mocked.listInteractions.mockResolvedValue([email, moved, added]);
    await userEvent.click(within(detail()).getByRole("button", { name: /Edit/ }));
    await userEvent.click(within(screen.getByTestId("edit-form")).getByRole("button", { name: "Submit stub" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/connections/c1?interaction=meeting"));
    expect(pressed()[0]).toHaveTextContent("Meeting");
  });

  it("passes the newest logged day and current follow-up to the log form", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ next_followup_at: "2027-01-19T12:00:00Z" }));
    // A newer system entry must not count as the latest interaction.
    const later = makeInteraction({ id: "later", interaction_type: "status_change", status_from: "connected", status_to: "pending", interaction_date: "2026-08-01T12:00:00Z" });
    mocked.listInteractions.mockResolvedValue([later, meeting, email, added]);
    renderPage();
    const form = await screen.findByTestId("log-form");
    expect(form).toHaveAttribute("data-latest-day", "2026-07-01");
    expect(form).toHaveAttribute("data-current-followup", "2027-01-19T12:00:00Z");
  });

  it("leaves the latest day unset when nothing is logged", async () => {
    mocked.listInteractions.mockResolvedValue([added]);
    renderPage();
    expect(await screen.findByTestId("log-form")).toHaveAttribute("data-latest-day", "");
  });

  it("hides the log form and connect prompt while editing the person", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ status: "pending" }));
    renderPage();
    await userEvent.click((await screen.findAllByRole("button", { name: /^Edit$/ }))[0]);
    expect(screen.queryByTestId("log-form")).not.toBeInTheDocument();
    expect(screen.queryByText(/Log an interaction to connect/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByTestId("log-form")).toBeInTheDocument();
    expect(screen.getByText(/Log an interaction to connect/)).toBeInTheDocument();
  });

  it("keeps the follow-up card visible while editing a connected person", async () => {
    renderPage();
    await userEvent.click((await screen.findAllByRole("button", { name: /^Edit$/ }))[0]);
    expect(screen.queryByTestId("log-form")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Next follow-up" })).toBeInTheDocument();
  });

  it("opens the person's Edit form in a modal dialog and returns focus to Edit", async () => {
    renderPage();
    const edit = (await screen.findAllByRole("button", { name: /^Edit$/ }))[0];
    await userEvent.click(edit);
    const dialog = screen.getByRole("dialog", { name: "Edit details" });
    expect(dialog).toHaveAttribute("open");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(edit).toHaveFocus();
  });

  it("opens an interaction's Edit form in a modal dialog", async () => {
    renderPage("/connections/c1?interaction=meeting");
    await screen.findByRole("list", { name: /Interactions/ });
    await userEvent.click(within(detail()).getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit interaction" });
    expect(within(dialog).getByTestId("edit-form")).toBeInTheDocument();
    // The detail card stays behind the backdrop.
    expect(detail()).toHaveTextContent("Coffee chat");
  });

  it("selects the first interaction created through Edit, even when it's older than Added", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ status: "pending" }));
    const addedToday = makeInteraction({ id: "added-today", interaction_type: "status_change", status_to: "pending", interaction_date: "2026-12-21T15:00:00Z" });
    mocked.listInteractions.mockResolvedValue([addedToday]);
    mocked.updateConnection.mockReset().mockResolvedValue(makeConnection());
    renderPage();
    await userEvent.click((await screen.findAllByRole("button", { name: /^Edit$/ }))[0]);
    const firstMeeting = makeInteraction({ id: "first", interaction_type: "meeting", message: "Lunch", interaction_date: "2026-12-20T12:00:00Z" });
    const connectedMark = makeInteraction({ id: "mark", interaction_type: "status_change", status_from: "pending", status_to: "connected", interaction_date: "2026-12-20T12:00:00Z" });
    mocked.listInteractions.mockResolvedValue([addedToday, firstMeeting, connectedMark]);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/connections/c1?interaction=first"));
    expect(detail()).toHaveTextContent("Lunch");
  });

  it("keeps the selection when a save creates no interaction", async () => {
    mocked.updateConnection.mockReset().mockResolvedValue(makeConnection());
    renderPage("/connections/c1?interaction=email");
    await userEvent.click((await screen.findAllByRole("button", { name: /^Edit$/ }))[0]);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocked.listInteractions).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("location")).toHaveTextContent("/connections/c1?interaction=email");
  });

  describe("gaps form", () => {
    beforeEach(() => {
      mocked.getConnection.mockResolvedValue(makeConnection({ status: "unknown", missing_fields: ["status"] }));
      mocked.listInteractions.mockResolvedValue([added]);
      mocked.updateConnection.mockReset().mockResolvedValue(makeConnection({ updated_at: "2026-12-21T00:00:00Z" }));
    });

    it("hides the log form and connect prompt while Connected asks for the first interaction", async () => {
      renderPage();
      await userEvent.click(await screen.findByRole("radio", { name: "Connected" }));
      expect(screen.queryByTestId("log-form")).not.toBeInTheDocument();
      expect(screen.queryByText(/Log an interaction to connect/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
      expect(screen.getByTestId("log-form")).toBeInTheDocument();
      expect(screen.getByText(/Log an interaction to connect/)).toBeInTheDocument();
    });

    it("Log end cap leads to the gaps box's first interaction while Connected is chosen", async () => {
      renderPage();
      await userEvent.click(await screen.findByRole("radio", { name: "Connected" }));
      await userEvent.click(screen.getByRole("button", { name: "Log" }));
      expect(screen.getByRole("radio", { name: "No interaction yet" })).toHaveFocus();
    });

    it("selects the first interaction it created", async () => {
      renderPage();
      await userEvent.click(await screen.findByRole("radio", { name: "Connected" }));
      const first = makeInteraction({ id: "first", interaction_type: "call", message: "Intro call", interaction_date: "2026-04-01T12:00:00Z" });
      mocked.listInteractions.mockResolvedValue([added, first]);
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/connections/c1?interaction=first"));
      expect(detail()).toHaveTextContent("Intro call");
    });
  });

  describe("on a small screen", () => {
    beforeEach(() => {
      vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
          matches: query.includes("max-width"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        })),
      );
      return () => vi.unstubAllGlobals();
    });

    it("puts the follow-up card right under the header, before the timeline", async () => {
      renderPage();
      const card = await screen.findByRole("region", { name: "Next follow-up" });
      const timeline = screen.getByRole("region", { name: "Timeline" });
      expect(card.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getAllByRole("region", { name: "Next follow-up" })).toHaveLength(1);
    });

    it("puts the connect prompt there for people not yet connected", async () => {
      mocked.getConnection.mockResolvedValue(makeConnection({ status: "pending" }));
      renderPage();
      const prompt = await screen.findByText(/Log an interaction to connect/);
      const timeline = screen.getByRole("region", { name: "Timeline" });
      expect(prompt.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("puts the log form right under the connect prompt, before the timeline", async () => {
      mocked.getConnection.mockResolvedValue(makeConnection({ status: "not_connected" }));
      renderPage();
      const prompt = await screen.findByText(/Log an interaction to connect/);
      const form = screen.getByRole("region", { name: "Log an interaction" });
      const timeline = screen.getByRole("region", { name: "Timeline" });
      expect(prompt.nextElementSibling).toBe(form);
      expect(form.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getAllByTestId("log-form")).toHaveLength(1);
    });

    it("puts the gaps box first, above the connect prompt and log form", async () => {
      mocked.getConnection.mockResolvedValue(makeConnection({ status: "unknown", missing_fields: ["status"] }));
      renderPage();
      const gaps = await screen.findByRole("region", { name: "A few gaps" });
      const prompt = screen.getByText(/Log an interaction to connect/);
      const form = screen.getByRole("region", { name: "Log an interaction" });
      expect(gaps.compareDocumentPosition(prompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(gaps.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getAllByRole("region", { name: "A few gaps" })).toHaveLength(1);
    });

    it("keeps the log form in the side column for connected people", async () => {
      renderPage();
      const form = await screen.findByRole("region", { name: "Log an interaction" });
      const timeline = screen.getByRole("region", { name: "Timeline" });
      expect(timeline.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });
});

describe("ConnectionDetailPage, person-level actions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocked.getConnection.mockReset().mockResolvedValue(makeConnection());
    mocked.listInteractions.mockReset().mockResolvedValue([meeting]);
    mocked.updateConnection.mockReset();
    mocked.deleteConnection.mockReset().mockResolvedValue(undefined);
  });

  function renderWithList() {
    render(
      <MemoryRouter initialEntries={["/connections/c1"]}>
        <Routes>
          <Route path="/connections/:id" element={<ConnectionDetailPage />} />
          <Route path="/connections" element={<p>People list</p>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("shows the load error, generic or not", async () => {
    mocked.getConnection.mockRejectedValueOnce(new Error("Not found"));
    renderWithList();
    expect(await screen.findByText("Not found")).toBeInTheDocument();
  });

  it("uses a generic load error", async () => {
    mocked.getConnection.mockRejectedValueOnce("x");
    renderWithList();
    expect(await screen.findByText("Failed to load connection")).toBeInTheDocument();
  });

  const confirmPersonDelete = async () =>
    userEvent.click(
      within(screen.getByRole("dialog", { name: "Delete this person?" })).getByRole("button", { name: "Delete" }),
    );

  it("deletes the person after confirming and goes back to People", async () => {
    renderWithList();
    await userEvent.click(await screen.findByRole("button", { name: "Delete connection" }));
    expect(screen.getByRole("dialog", { name: "Delete this person?" })).toHaveTextContent(
      "Ada Lovelace and all of their interactions will be removed. This cannot be undone.",
    );
    expect(mocked.deleteConnection).not.toHaveBeenCalled();
    await confirmPersonDelete();
    expect(mocked.deleteConnection).toHaveBeenCalledWith("c1");
    expect(await screen.findByText("People list")).toBeInTheDocument();
  });

  it("keeps the person when the confirmation is cancelled", async () => {
    renderWithList();
    await userEvent.click(await screen.findByRole("button", { name: "Delete connection" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocked.deleteConnection).not.toHaveBeenCalled();
  });

  it("closes on Escape without deleting", async () => {
    renderWithList();
    await userEvent.click(await screen.findByRole("button", { name: "Delete connection" }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocked.deleteConnection).not.toHaveBeenCalled();
  });

  it("shows why a delete failed, generic or not", async () => {
    mocked.deleteConnection.mockRejectedValueOnce(new Error("Locked")).mockRejectedValueOnce("x");
    renderWithList();
    const button = await screen.findByRole("button", { name: "Delete connection" });
    await userEvent.click(button);
    await confirmPersonDelete();
    expect(await screen.findByText("Locked")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(button);
    await confirmPersonDelete();
    expect(await screen.findByText("Delete failed")).toBeInTheDocument();
  });

  it("links to email, phone and LinkedIn", async () => {
    mocked.getConnection.mockResolvedValue(
      makeConnection({ email: "ada@example.com", phone_number: "555", job_title: null, company: null }),
    );
    renderWithList();
    expect(await screen.findByRole("link", { name: "Email Ada Lovelace" })).toHaveAttribute("href", "mailto:ada@example.com");
    expect(screen.getByRole("link", { name: "Call Ada Lovelace" })).toHaveAttribute("href", "tel:555");
    expect(screen.getByRole("link", { name: "Ada Lovelace on LinkedIn" })).toHaveAttribute("target", "_blank");
    expect(screen.getByText("No role on file")).toBeInTheDocument();
  });

  it("undoes 'doesn't have one' for LinkedIn and company", async () => {
    mocked.getConnection.mockResolvedValue(
      makeConnection({ linkedin_url: null, linkedin_not_applicable: true, company: null, company_not_applicable: true }),
    );
    mocked.updateConnection.mockResolvedValue(makeConnection({ linkedin_url: null, company: null }));
    renderWithList();
    const undos = await screen.findAllByRole("button", { name: "Undo" });
    expect(undos).toHaveLength(2);
    await userEvent.click(undos[0]);
    expect(mocked.updateConnection).toHaveBeenCalledWith("c1", { linkedin_not_applicable: false });
    await waitFor(() => expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(0));
  });

  it("shows an error if undo fails, generic or not", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ company: null, company_not_applicable: true }));
    mocked.updateConnection.mockRejectedValueOnce(new Error("Offline")).mockRejectedValueOnce("x");
    renderWithList();
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Offline")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Save failed")).toBeInTheDocument();
  });

  it("opens the edit form from 'Add details' and cancels it", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ notes_summary: null }));
    renderWithList();
    await userEvent.click(await screen.findByRole("button", { name: "Add details" }));
    const dialog = screen.getByRole("dialog", { name: "Edit details" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("prompts to log an interaction for someone not connected", async () => {
    mocked.getConnection.mockResolvedValue(makeConnection({ status: "pending", first_name: null }));
    renderWithList();
    expect(await screen.findByText("Log an interaction to connect with this person and schedule a follow-up")).toBeInTheDocument();
  });

  describe("message drafter", () => {
    beforeEach(() => {
      authUser = { first_name: "Ada", last_name: "Byron" };
    });

    it("offers a draft addressed to the person and signed by the user", async () => {
      renderPage();
      const toggle = await screen.findByRole("button", { name: /write/i });
      await userEvent.click(toggle);
      const body = screen.getByRole("textbox", { name: /message/i }) as HTMLTextAreaElement;
      expect(body.value).toContain("Ada Byron");
      expect(body.value).not.toContain("{{");
    });

    it("leaves a blank to fill when the user has no name", async () => {
      authUser = { first_name: null, last_name: null };
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: /write/i }));
      const body = screen.getByRole("textbox", { name: /message/i }) as HTMLTextAreaElement;
      expect(body.value).toContain("[Your name]");
      expect(body.value).not.toContain("Unnamed connection");
    });
  });
});
