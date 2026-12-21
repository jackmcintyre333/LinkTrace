import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { freezeTime, makeConnection, nineAmIn } from "../test/fixtures";
import type { ConnectionCreate } from "../types";
import { ConnectionForm } from "./ConnectionForm";

function setup(initial?: ConnectionCreate) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<ConnectionForm initial={initial} submitLabel="Save" onSubmit={onSubmit} />);
  const submit = () => userEvent.click(screen.getByRole("button", { name: "Save" }));
  return { onSubmit, submit };
}

const picker = () => screen.queryByRole("group", { name: "Remind me to follow up in" });

describe("ConnectionForm follow-up", () => {
  freezeTime();

  it("asks when a new connection is connected, defaulting to 6 months", async () => {
    const { onSubmit, submit } = setup();
    expect(picker()).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    expect(picker()).toBeInTheDocument();

    await submit();
    // Calendar months: 15 Jan + 6 months is 15 Jul.
    expect(onSubmit.mock.calls[0][0].next_followup_at).toBe(nineAmIn(181));
  });

  it("sends null for no reminder", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "No reminder" }));
    await submit();
    expect(onSubmit.mock.calls[0][0].next_followup_at).toBeNull();
  });

  it("does not send a follow-up for someone not connected", async () => {
    const { onSubmit, submit } = setup();
    await submit();
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("next_followup_at");
  });

  it("asks when an edit changes the status to connected", async () => {
    const { onSubmit, submit } = setup(makeConnection({ status: "pending" }));
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "3 months" }));
    await submit();
    expect(onSubmit.mock.calls[0][0].next_followup_at).toBe(nineAmIn(90));
  });

  it("never echoes an existing follow-up back, even an overdue one", async () => {
    const { onSubmit, submit } = setup(makeConnection({ next_followup_at: "2026-12-01T09:00:00Z" }));
    expect(picker()).not.toBeInTheDocument();
    await submit();
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("next_followup_at");
  });

  it("asks nothing about a first interaction for someone already connected", () => {
    setup(makeConnection());
    expect(screen.queryByRole("group", { name: "First interaction" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("When you connected")).toBeInTheDocument();
  });
});

describe("ConnectionForm first interaction", () => {
  freezeTime();

  it("counts the follow-up from when you connected for no interaction yet", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "No interaction yet" }));
    await userEvent.clear(screen.getByLabelText("When you connected"));
    await userEvent.type(screen.getByLabelText("When you connected"), "2026-10-01");
    await userEvent.click(screen.getByRole("radio", { name: "1 month" }));
    expect(screen.getByText("That date has passed, so this follow-up will be due now.")).toBeInTheDocument();
    await submit();
    const sent = onSubmit.mock.calls[0][0];
    expect(sent.connected_on).toBe("2026-10-01");
    expect(sent.next_followup_at).toBe(new Date(2026, 10, 1, 9).toISOString());
  });

  it("is only asked once Connected is chosen, defaulting to logging it now", async () => {
    setup();
    expect(screen.queryByRole("group", { name: "First interaction" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
    expect(screen.queryByRole("group", { name: "First interaction" })).not.toBeInTheDocument();
    expect(picker()).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    expect(screen.getByRole("radio", { name: "Log it now" })).toBeChecked();
    expect(screen.queryByLabelText("When you connected")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "No interaction yet" }));
    expect(screen.getByLabelText("When you connected")).toBeInTheDocument();
  });

  it("logs it now, dated by When, and counts the follow-up from that date", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "Log it now" }));
    expect(screen.queryByLabelText("When you connected")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Meeting" }));
    await userEvent.click(screen.getByRole("radio", { name: "Yesterday" }));
    await userEvent.type(screen.getByLabelText("Interaction notes"), "Coffee");
    await submit();

    const sent = onSubmit.mock.calls[0][0];
    expect(sent.first_interaction).toEqual({
      interaction_type: "meeting",
      outreach_method: null,
      message: "Coffee",
      interaction_date: new Date(2027, 0, 14, 12).toISOString(),
    });
    expect(sent.connected_on).toBe("2027-01-14");
    expect(sent.next_followup_at).toBe(nineAmIn(180));
  });

  it("asks on edit when the status switches to Connected", async () => {
    const { onSubmit, submit } = setup(makeConnection({ status: "pending" }));
    expect(screen.queryByRole("group", { name: "First interaction" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "Log it now" }));
    await submit();
    expect(onSubmit.mock.calls[0][0].first_interaction.interaction_type).toBe("outreach");
  });
});
