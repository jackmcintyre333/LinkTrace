import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { makeConnection } from "../test/fixtures";
import { MessageDrafter } from "./MessageDrafter";

function mockClipboard(clipboard: { writeText: (text: string) => Promise<void> } | undefined) {
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true, writable: true });
}

async function setup(connection = makeConnection(), senderName: string | null = "Grace Hopper") {
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue(undefined);
  mockClipboard({ writeText }); // After setup(), which installs its own stub.
  const view = render(<MessageDrafter connection={connection} senderName={senderName} />);
  await user.click(screen.getByRole("button", { name: /write/i }));
  return { user, writeText, view };
}

const subject = () => screen.getByLabelText("Subject") as HTMLInputElement;
const body = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
const template = () => screen.getByLabelText("Template");

describe("MessageDrafter", () => {
  it("is collapsed by default and expands", async () => {
    const user = userEvent.setup();
    render(<MessageDrafter connection={makeConnection()} />);
    expect(screen.getByRole("heading", { name: "Draft a message" })).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: /write/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Template")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(template()).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByLabelText("Template")).not.toBeInTheDocument();
  });

  it("groups 18 templates by category", async () => {
    await setup();
    expect(screen.getAllByRole("option")).toHaveLength(18);
    expect(screen.getAllByRole("group").map((g) => g.getAttribute("label"))).toEqual(
      expect.arrayContaining(["Reconnect", "Thank you", "Congratulations", "Ask", "Share"]),
    );
  });

  it("fills the chosen template with the person's details", async () => {
    const { user } = await setup();
    await user.selectOptions(template(), "Congratulations on a new role");
    expect(subject()).toHaveValue("Congratulations on the new role!");
    expect(body().value).toMatch(/^Hi Ada,/);
    expect(body().value).toContain("new role at Analytical Engines");
    expect(body().value.trimEnd()).toMatch(/Grace Hopper$/);
    expect(screen.getByText(/^\d+ \/ 300$/)).toBeInTheDocument();
  });

  it("falls back when details are missing", async () => {
    await setup(makeConnection({ first_name: null, company: null }), null);
    expect(body().value).toMatch(/^Hi there,/);
    expect(body().value.trimEnd()).toMatch(/\[Your name\]$/);
    expect(body().value).not.toContain("{{");
  });

  it("copies the edited body and subject", async () => {
    const { user, writeText } = await setup();
    await user.clear(body());
    await user.type(body(), "Hi Ada, quick hello");
    expect(screen.getByText("19 / 300")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("Hi Ada, quick hello");
    expect(await screen.findByText("Copied")).toBeInTheDocument();

    await user.clear(subject());
    await user.type(subject(), "Hello");
    await user.click(screen.getByRole("button", { name: "Copy subject" }));
    expect(writeText).toHaveBeenLastCalledWith("Hello");
    expect(await screen.findByText("Subject copied")).toBeInTheDocument();
  });

  it("selects the text and shows a hint when the clipboard is unavailable", async () => {
    const { user } = await setup();
    mockClipboard(undefined);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText("Press Ctrl/⌘+C to copy")).toBeInTheDocument();
    expect(body()).toHaveFocus();
    expect(body().selectionStart).toBe(0);
    expect(body().selectionEnd).toBe(body().value.length);
  });

  it("falls back when the clipboard write is rejected", async () => {
    const { user, writeText } = await setup();
    writeText.mockRejectedValue(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText("Press Ctrl/⌘+C to copy")).toBeInTheDocument();
  });

  it("resets to the template's text", async () => {
    const { user } = await setup();
    const original = body().value;
    const reset = screen.getByRole("button", { name: "Reset" });
    expect(reset).toBeDisabled();

    await user.type(body(), " Extra.");
    expect(reset).toBeEnabled();
    await user.click(reset);
    expect(body()).toHaveValue(original);
    expect(reset).toBeDisabled();
  });

  it("switches templates straight away when nothing was edited", async () => {
    const { user } = await setup();
    await user.selectOptions(template(), "Alumni reconnect");
    expect(screen.queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(subject()).toHaveValue("Fellow alum saying hello");
  });

  it("asks before discarding edits when switching templates", async () => {
    const { user } = await setup();
    await user.clear(body());
    await user.type(body(), "My own words");

    // Keep editing: nothing changes.
    await user.selectOptions(template(), "Alumni reconnect");
    expect(screen.getByRole("alert")).toHaveTextContent("Replace your edits with “Alumni reconnect”?");
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(body()).toHaveValue("My own words");
    expect(template()).toHaveValue("long-time-catch-up");

    // Replace: loads the new template.
    await user.selectOptions(template(), "Alumni reconnect");
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(template()).toHaveValue("alumni-reconnect");
    expect(subject()).toHaveValue("Fellow alum saying hello");
    expect(body().value).toMatch(/^Hi Ada,/);
  });

  it("flags a message over LinkedIn's 300-character limit", async () => {
    const { user } = await setup();
    await user.clear(body());
    await user.click(body());
    await user.paste("x".repeat(301));
    expect(screen.getByText(/^301 \/ 300/)).toHaveTextContent("over LinkedIn's limit");
  });

  it("re-fills for a different person", async () => {
    const { user, view } = await setup();
    await user.type(body(), " Edited.");
    view.rerender(
      <MessageDrafter connection={makeConnection({ id: "c2", first_name: "Alan" })} senderName="Grace Hopper" />,
    );
    expect(body().value).toMatch(/^Hi Alan,/);
    expect(body().value).not.toContain("Edited.");
  });
});
