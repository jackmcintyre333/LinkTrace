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
    expect(onSubmit.mock.calls[0][0].next_followup_at).toBe(nineAmIn(180));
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

  it("keeps an existing follow-up when becoming connected", async () => {
    const { onSubmit, submit } = setup(
      makeConnection({ status: "pending", next_followup_at: "2027-03-01T09:00:00Z" }),
    );
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    expect(picker()).not.toBeInTheDocument();
    expect(screen.getByText(/Your follow-up stays on/)).toBeInTheDocument();
    await submit();
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("next_followup_at");
  });
});
