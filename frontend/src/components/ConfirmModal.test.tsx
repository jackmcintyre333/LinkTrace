import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmModal } from "./ConfirmModal";

function setup(props: Partial<Parameters<typeof ConfirmModal>[0]> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmModal title="Delete this thing?" onConfirm={onConfirm} onCancel={onCancel} {...props}>
      This cannot be undone.
    </ConfirmModal>,
  );
  return { onConfirm, onCancel, dialog: screen.getByRole("dialog", { name: "Delete this thing?" }) };
}

describe("ConfirmModal", () => {
  it("shows the message with Cancel and a Delete button by default", async () => {
    const { dialog, onConfirm, onCancel } = setup();
    expect(dialog).toHaveTextContent("This cannot be undone.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels with the Cancel button or Esc", async () => {
    const { dialog, onConfirm, onCancel } = setup();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("uses custom labels", () => {
    const { dialog } = setup({ confirmLabel: "Remove", busyLabel: "Removing…" });
    expect(within(dialog).getByRole("button", { name: "Remove" })).toBeEnabled();
  });

  it("disables both buttons and ignores Esc while busy", () => {
    const { dialog, onCancel } = setup({ busy: true, confirmLabel: "Remove", busyLabel: "Removing…" });
    expect(within(dialog).getByRole("button", { name: "Removing…" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onCancel).not.toHaveBeenCalled();
  });
});
