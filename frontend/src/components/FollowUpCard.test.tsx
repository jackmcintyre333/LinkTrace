import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { freezeTime, makeConnection, nineAmIn } from "../test/fixtures";
import { FollowUpCard } from "./FollowUpCard";

vi.mock("../api/client", () => ({ api: { updateConnection: vi.fn() } }));
const updateConnection = vi.mocked(api.updateConnection);

const scheduled = makeConnection({ next_followup_at: nineAmIn(20) });
const saved = makeConnection({ next_followup_at: null });

function setup(connection = scheduled) {
  const onUpdated = vi.fn();
  render(<FollowUpCard connection={connection} onUpdated={onUpdated} />);
  return { onUpdated };
}

describe("FollowUpCard", () => {
  freezeTime();
  beforeEach(() => {
    updateConnection.mockReset().mockResolvedValue(saved);
  });

  it("reschedules with the picker", async () => {
    const { onUpdated } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));

    // Opens on the current date.
    expect(screen.getByRole("radio", { name: "Custom date" })).toBeChecked();
    expect(screen.getByLabelText("Follow-up date")).toHaveValue("2027-02-04");

    await userEvent.click(screen.getByRole("radio", { name: "3 months" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(updateConnection).toHaveBeenCalledWith("c1", { next_followup_at: nineAmIn(90) });
    expect(onUpdated).toHaveBeenCalledWith(saved);
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("cancels without saving", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(updateConnection).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });

  it("removes the follow-up after confirming", async () => {
    const { onUpdated } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = screen.getByRole("dialog", { name: "Remove this follow-up?" });
    expect(dialog).toHaveTextContent("You won't get a reminder for Ada.");
    expect(updateConnection).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { next_followup_at: null });
    expect(onUpdated).toHaveBeenCalledWith(saved);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the follow-up when removal is cancelled", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(updateConnection).not.toHaveBeenCalled();
  });

  it("closes the dialog and shows the error when removal fails", async () => {
    updateConnection.mockRejectedValue(new Error("Locked"));
    const { onUpdated } = setup(makeConnection({ first_name: null, next_followup_at: nineAmIn(20) }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("You won't get a reminder for this person.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Locked")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("offers to set one when none is scheduled", async () => {
    setup(saved);
    expect(screen.getByText("None scheduled.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Set follow-up" }));
    expect(screen.getByRole("radio", { name: "6 months" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { next_followup_at: nineAmIn(181) }); // 6 calendar months: Jan 15 → Jul 15
  });

  it("shows the error and stays open when saving fails", async () => {
    updateConnection.mockRejectedValue(new Error("follow-up must be in the future"));
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("follow-up must be in the future")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });
});
