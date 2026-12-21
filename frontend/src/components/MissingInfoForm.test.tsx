import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { freezeTime, makeConnection, nineAmIn } from "../test/fixtures";
import { MissingInfoForm } from "./MissingInfoForm";

vi.mock("../api/client", () => ({ api: { updateConnection: vi.fn() } }));
const updateConnection = vi.mocked(api.updateConnection);

const imported = makeConnection({
  status: "unknown",
  connected_on: "2026-06-01",
  missing_fields: ["status"],
});

function setup() {
  const onSaved = vi.fn();
  render(<MissingInfoForm connection={imported} submitLabel="Save" onSaved={onSaved} />);
  return { onSaved };
}

describe("MissingInfoForm follow-up", () => {
  freezeTime();
  beforeEach(() => {
    updateConnection.mockReset().mockResolvedValue(makeConnection());
  });

  it("asks when to follow up once Connected is chosen", async () => {
    setup();
    expect(screen.queryByRole("radio", { name: "6 months" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "12 months" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    // Counted from their connected date (1 Jun 2026), not today.
    expect(updateConnection).toHaveBeenCalledWith("c1", {
      status: "connected",
      next_followup_at: new Date(2027, 5, 1, 9).toISOString(),
    });
  });

  it("counts from the connected date it asks for, due now if that's passed", async () => {
    render(
      <MissingInfoForm
        connection={makeConnection({ status: "unknown", connected_on: null, missing_fields: ["status", "connected_on"] })}
        submitLabel="Save"
        onSaved={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.type(screen.getByLabelText("When you connected"), "2026-10-15");
    await userEvent.click(screen.getByRole("radio", { name: "1 month" }));
    expect(screen.getByText("That date has passed, so this follow-up will be due now.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", {
      status: "connected",
      connected_on: "2026-10-15",
      next_followup_at: new Date(2026, 10, 15, 9).toISOString(),
    });
  });

  it("counts from today when no connected date is known yet", async () => {
    render(
      <MissingInfoForm
        connection={makeConnection({ status: "unknown", connected_on: null, missing_fields: ["status", "connected_on"] })}
        submitLabel="Save"
        onSaved={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "3 months" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { status: "connected", next_followup_at: nineAmIn(90) });
  });

  it("sends null for no reminder", async () => {
    setup();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "No reminder" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { status: "connected", next_followup_at: null });
  });

  it("leaves the follow-up alone for other statuses", async () => {
    setup();
    await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { status: "pending" });
  });

  it("logs a first interaction instead of asking when they connected", async () => {
    render(
      <MissingInfoForm
        connection={makeConnection({ status: "unknown", connected_on: null, missing_fields: ["status", "connected_on"] })}
        submitLabel="Save"
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("When you connected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "Log it now" }));
    expect(screen.queryByLabelText("When you connected")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Pick a date" }));
    await userEvent.clear(screen.getByLabelText("Date"));
    await userEvent.type(screen.getByLabelText("Date"), "2026-01-10");
    await userEvent.click(screen.getByRole("radio", { name: "LinkedIn" }));
    // Six months after the interaction has passed already.
    expect(screen.getByText("That date has passed, so this follow-up will be due now.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(updateConnection).toHaveBeenCalledWith("c1", {
      status: "connected",
      connected_on: "2026-01-10",
      next_followup_at: new Date(2026, 6, 10, 9).toISOString(),
      first_interaction: {
        interaction_type: "linkedin",
        outreach_method: null,
        message: null,
        interaction_date: new Date(2026, 0, 10, 12).toISOString(),
      },
    });
  });
});

describe("MissingInfoForm checklist", () => {
  const gappy = makeConnection({
    status: "unknown",
    notes_summary: null,
    company: null,
    missing_fields: ["status", "notes_summary", "company"],
  });
  const needed = () => screen.getByRole("list", { name: "Still needed" });

  beforeEach(() => {
    updateConnection.mockReset().mockResolvedValue(makeConnection());
  });

  it("lists what's missing and ticks items off as they're filled", async () => {
    render(<MissingInfoForm connection={gappy} submitLabel="Save" onSaved={vi.fn()} />);
    const items = () => Array.from(needed().querySelectorAll("li")).map((li) => li.textContent);
    expect(items()).toEqual(["Status (missing)", "General personal details (missing)", "Company (missing)"]);
    expect(screen.getAllByText("Needed")).toHaveLength(3);

    await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
    await userEvent.type(screen.getByLabelText("Company"), "Acme");
    expect(items()).toEqual(["Status (filled in)", "General personal details (missing)", "Company (filled in)"]);
    expect(screen.getAllByText("Needed")).toHaveLength(1);
    expect(screen.getAllByText("Filled in")).toHaveLength(2);
  });

  it("can't save until something is filled, and says what saving does", async () => {
    render(<MissingInfoForm connection={gappy} submitLabel="Save" onSaved={vi.fn()} />);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription("Fill in at least one item to save.");

    await userEvent.type(screen.getByLabelText("General personal details"), "Met at a meetup");
    expect(save).toBeEnabled();
    expect(save).toHaveAccessibleDescription("Saves General personal details. Status and Company can wait.");

    await userEvent.click(screen.getByRole("checkbox", { name: "Doesn't apply" }));
    await userEvent.click(screen.getByRole("radio", { name: "Not connected" }));
    expect(save).toHaveAccessibleDescription("Saves Status, General personal details and Company.");

    await userEvent.click(save);
    expect(updateConnection).toHaveBeenCalledWith("c1", {
      status: "not_connected",
      notes_summary: "Met at a meetup",
      company_not_applicable: true,
    });
  });

  it("doesn't count the connected date as a gap when blank saves today", async () => {
    render(
      <MissingInfoForm
        connection={makeConnection({ status: "unknown", connected_on: null, missing_fields: ["status", "connected_on"] })}
        submitLabel="Save"
        onSaved={vi.fn()}
      />,
    );
    const items = () => Array.from(needed().querySelectorAll("li")).map((li) => li.textContent);
    // Pending keeps it a gap: blank saves nothing.
    await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
    expect(items()).toEqual(["Status (filled in)", "When you connected (missing)"]);

    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    expect(items()).toEqual(["Status (filled in)"]);
    expect(screen.queryByText("Needed")).not.toBeInTheDocument();
    expect(screen.getByText("Leave blank for today.")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveAccessibleDescription("Saves Status and today as when you connected.");

    await userEvent.type(screen.getByLabelText("When you connected"), "2026-10-15");
    expect(save).toHaveAccessibleDescription("Saves Status.");
  });

  it("tells the page while Connected opens the first-interaction block", async () => {
    const onChange = vi.fn();
    render(
      <MissingInfoForm connection={gappy} submitLabel="Save" onSaved={vi.fn()} onBecomingConnectedChange={onChange} />,
    );
    expect(onChange).toHaveBeenLastCalledWith(false);
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    expect(onChange).toHaveBeenLastCalledWith(true);
    await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});
