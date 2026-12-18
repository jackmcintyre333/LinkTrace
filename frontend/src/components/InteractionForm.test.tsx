import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { freezeTime, nineAmIn } from "../test/fixtures";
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
      expect.objectContaining({ set_connection_followup: true, followup_reminder_date: nineAmIn(180) }),
    );
  });

  it("uses the chosen preset", async () => {
    const { onSubmit, submit } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "1 month" }));
    await submit();
    expect(onSubmit.mock.calls[0][0].followup_reminder_date).toBe(nineAmIn(30));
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
