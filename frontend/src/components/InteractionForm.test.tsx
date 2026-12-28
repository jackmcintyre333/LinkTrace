import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NOW, freezeTime, nineAmIn } from "../test/fixtures";
import { formatDay } from "../lib/utils";
import type { Interaction } from "../types";
import { InteractionForm } from "./InteractionForm";

function setup() {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<InteractionForm onSubmit={onSubmit} />);
  const submit = () => userEvent.click(screen.getByRole("button", { name: "Add to timeline" }));
  return { onSubmit, submit };
}

describe("InteractionForm follow-up", () => {
  freezeTime();

  it("schedules 6 months out by default", async () => {
    const { onSubmit, submit } = setup();
    await submit();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ set_connection_followup: true, followup_reminder_date: nineAmIn(181) }),
    );
  });

  it("uses the chosen preset", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "1 month" }));
    await submit();
    expect(onSubmit.mock.calls[0][0].followup_reminder_date).toBe(nineAmIn(31));
  });

  it("uses a custom date", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Custom date" }));
    await userEvent.type(screen.getByLabelText("Follow-up date"), "2027-01-22");
    await submit();
    expect(onSubmit.mock.calls[0][0].followup_reminder_date).toBe(nineAmIn(7));
  });

  it("clears the follow-up for no reminder", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "No reminder" }));
    await submit();
    const sent = onSubmit.mock.calls[0][0];
    expect(sent.clear_followup).toBe(true);
    expect(sent).not.toHaveProperty("followup_reminder_date");
  });

  it("asks for a date before submitting a custom date", async () => {
    const { onSubmit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Custom date" }));
    // Bypass the browser's required-field check to reach the form's own guard.
    screen.getByRole("button", { name: "Add to timeline" }).closest("form")!.noValidate = true;
    await userEvent.click(screen.getByRole("button", { name: "Add to timeline" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Pick a follow-up date.")).toBeInTheDocument();
  });
});

describe("InteractionForm when", () => {
  freezeTime();

  it("dates today's interaction now and counts the follow-up from a past day", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Yesterday" }));
    await submit();
    const sent = onSubmit.mock.calls[0][0];
    expect(sent.interaction_date).toBe(new Date(2027, 0, 14, 12).toISOString());
    expect(sent.followup_reminder_date).toBe(nineAmIn(180));
    expect(sent.utc_offset_minutes).toBe(0 - new Date(2027, 0, 14, 12).getTimezoneOffset());
  });

  it("sends now for today", async () => {
    const { onSubmit, submit } = setup();
    await submit();
    expect(onSubmit.mock.calls[0][0].interaction_date).toBe(NOW.toISOString());
  });

  it("goes back to Today after saving", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Pick a date" }));
    await userEvent.clear(screen.getByLabelText("Date"));
    await userEvent.type(screen.getByLabelText("Date"), "2027-01-10");
    await submit();
    expect(onSubmit).toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "Today" })).toBeChecked();
    expect(screen.queryByLabelText("Date")).not.toBeInTheDocument();
  });

  it("says logging connects the person", () => {
    render(<InteractionForm onSubmit={vi.fn()} willConnect personFirstName="Ada" />);
    expect(screen.getByText("Logging this marks Ada as connected.")).toBeInTheDocument();
  });
});

describe("InteractionForm older than the newest interaction", () => {
  freezeTime();

  function setupOlder(currentFollowup: string | null) {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<InteractionForm onSubmit={onSubmit} latestInteractionDay="2027-01-12" currentFollowup={currentFollowup} />);
    return onSubmit;
  }

  async function pickDay(day: string) {
    await userEvent.click(screen.getByRole("radio", { name: "Pick a date" }));
    await userEvent.clear(screen.getByLabelText("Date"));
    await userEvent.type(screen.getByLabelText("Date"), day);
  }

  it("keeps the follow-up and sends no follow-up fields", async () => {
    const onSubmit = setupOlder(nineAmIn(20));
    await pickDay("2027-01-05");
    expect(screen.queryByRole("radio", { name: "6 months" })).not.toBeInTheDocument();
    expect(screen.getByText(/^Your follow-up stays on /)).toHaveTextContent(formatDay("2027-02-04"));
    await userEvent.click(screen.getByRole("button", { name: "Add to timeline" }));
    const sent = onSubmit.mock.calls[0][0];
    expect(sent.set_connection_followup).toBe(true);
    expect(sent).not.toHaveProperty("followup_reminder_date");
    expect(sent).not.toHaveProperty("clear_followup");
  });

  it("says when there's no follow-up", async () => {
    setupOlder(null);
    await pickDay("2027-01-05");
    expect(screen.getByText("No follow-up is scheduled.")).toBeInTheDocument();
  });

  it("shows the picker for the newest day or later", async () => {
    setupOlder(null);
    expect(screen.getByRole("radio", { name: "6 months" })).toBeInTheDocument();
    await pickDay("2027-01-12");
    expect(screen.getByRole("radio", { name: "6 months" })).toBeInTheDocument();
  });
});

const existing: Interaction = {
  id: "i1",
  connection_id: "c1",
  interaction_type: "call",
  direction: "outbound",
  outreach_method: "Phone",
  message: "Talked about jobs",
  interaction_date: new Date(2026, 10, 3, 16, 30).toISOString(),
  followup_reminder_date: null,
  status_from: null,
  status_to: null,
  created_at: "2026-11-03T16:30:00Z",
};

describe("InteractionForm edit mode", () => {
  freezeTime();

  function setupEdit() {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    render(<InteractionForm initial={existing} onSubmit={onSubmit} onCancel={onCancel} />);
    return { onSubmit, onCancel };
  }

  it("prefills, hides the follow-up and sends only the interaction's fields", async () => {
    const { onSubmit } = setupEdit();
    expect(screen.getByRole("radio", { name: "Call" })).toBeChecked();
    expect(screen.getByLabelText(/Via/)).toHaveValue("Phone");
    expect(screen.getByLabelText("Interaction notes")).toHaveValue("Talked about jobs");
    expect(screen.getByLabelText("Date")).toHaveValue("2026-11-03");
    expect(screen.queryByRole("radio", { name: "6 months" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Meeting" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    // The day is unchanged, so its original time is kept.
    expect(onSubmit).toHaveBeenCalledWith({
      interaction_type: "meeting",
      outreach_method: "Phone",
      message: "Talked about jobs",
      interaction_date: existing.interaction_date,
    });
  });

  it("moves the date to noon on a new day", async () => {
    const { onSubmit } = setupEdit();
    await userEvent.click(screen.getByRole("radio", { name: "Yesterday" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSubmit.mock.calls[0][0].interaction_date).toBe(new Date(2027, 0, 14, 12).toISOString());
  });

  it("cancels", async () => {
    const { onCancel } = setupEdit();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("keeps ids unique next to a log form", () => {
    render(
      <>
        <InteractionForm initial={existing} onSubmit={vi.fn()} />
        <InteractionForm onSubmit={vi.fn()} />
      </>,
    );
    const notes = screen.getAllByLabelText("Interaction notes");
    expect(notes).toHaveLength(2);
    expect(notes[0].id).not.toBe(notes[1].id);
    expect(document.querySelectorAll("#interaction-type")).toHaveLength(1);
  });
});
