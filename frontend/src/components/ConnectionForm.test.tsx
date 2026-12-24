import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, type Mock } from "vitest";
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

describe("ConnectionForm fields and enrichment", () => {
  function setupFull(overrides: { onSubmit?: Mock; onEnrich?: Mock } = {}) {
    const props = {
      submitLabel: "Save",
      onSubmit: vi.fn().mockResolvedValue(undefined),
      onEnrich: vi.fn(),
      onCancel: vi.fn(),
      onFormChange: vi.fn(),
      ...overrides,
    };
    render(<ConnectionForm {...props} />);
    return props;
  }

  it("sends what was typed, with blanks as null", async () => {
    const { onSubmit, onFormChange } = setupFull();
    await userEvent.type(screen.getByLabelText("First name"), "Ada");
    await userEvent.type(screen.getByLabelText("Last name"), "L");
    await userEvent.type(screen.getByLabelText("Job title"), "CTO");
    await userEvent.type(screen.getByLabelText("Company"), "Acme");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Phone"), "555");
    await userEvent.type(screen.getByLabelText("LinkedIn URL"), "https://linkedin.com/in/ada");
    await userEvent.type(screen.getByLabelText("How you met"), "Conference");
    await userEvent.type(screen.getByLabelText("General personal details"), "Likes tea");
    await userEvent.type(screen.getByLabelText("Phone"), "{backspace}{backspace}{backspace}");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      first_name: "Ada",
      last_name: "L",
      job_title: "CTO",
      company: "Acme",
      email: "ada@example.com",
      phone_number: null,
      linkedin_url: "https://linkedin.com/in/ada",
      source: "Conference",
      notes_summary: "Likes tea",
      status: "not_connected",
    });
    expect(onFormChange).toHaveBeenLastCalledWith(expect.objectContaining({ first_name: "Ada" }));
  });

  it("fills in from LinkedIn with Enter", async () => {
    const onEnrich = vi.fn().mockResolvedValue({ first_name: "Ada", job_title: "CTO", linkedin_url: null });
    setupFull({ onEnrich });
    await userEvent.type(screen.getByLabelText(/Start from a LinkedIn profile/), "  linkedin.com/in/ada {Enter}");
    expect(onEnrich).toHaveBeenCalledWith("linkedin.com/in/ada");
    expect(await screen.findByRole("status")).toHaveTextContent("Filled in from LinkedIn. Check it over below.");
    expect(screen.getByLabelText("First name")).toHaveValue("Ada");
    expect(screen.getByLabelText("LinkedIn URL")).toHaveValue("linkedin.com/in/ada");
  });

  it("says when only the name came from the URL", async () => {
    const onEnrich = vi.fn().mockResolvedValue({ first_name: "Ada", linkedin_url: "https://linkedin.com/in/ada" });
    setupFull({ onEnrich });
    await userEvent.type(screen.getByLabelText(/Start from a LinkedIn profile/), "linkedin.com/in/ada");
    await userEvent.click(screen.getByRole("button", { name: "Fill in" }));
    expect(await screen.findByRole("status")).toHaveTextContent("We took the name from the URL.");
    expect(screen.getByLabelText("LinkedIn URL")).toHaveValue("https://linkedin.com/in/ada");
  });

  it("shows enrichment errors", async () => {
    const onEnrich = vi.fn().mockRejectedValue(new Error("Profile not found"));
    setupFull({ onEnrich });
    await userEvent.type(screen.getByLabelText(/Start from a LinkedIn profile/), "x{Enter}");
    expect(await screen.findByText("Profile not found")).toBeInTheDocument();
  });

  it("uses a generic enrichment error", async () => {
    const onEnrich = vi.fn().mockRejectedValue("x");
    setupFull({ onEnrich });
    await userEvent.type(screen.getByLabelText(/Start from a LinkedIn profile/), "x{Enter}");
    expect(await screen.findByText("Enrichment failed")).toBeInTheDocument();
  });

  it("does nothing on Enter with an empty link", async () => {
    const { onEnrich } = setupFull();
    await userEvent.type(screen.getByLabelText(/Start from a LinkedIn profile/), "   {Enter}");
    expect(onEnrich).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Fill in" })).toBeDisabled();
  });

  it("shows save errors, generic or not", async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error("Duplicate")).mockRejectedValueOnce("x");
    setupFull({ onSubmit });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Duplicate")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Save failed")).toBeInTheDocument();
  });

  it("cancels", async () => {
    const { onCancel } = setupFull();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("asks for a status when the import didn't give one", () => {
    render(<ConnectionForm initial={makeConnection({ status: "unknown" })} submitLabel="Save" onSubmit={vi.fn()} />);
    expect(screen.getByText("Your import didn't say. Pick one.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.queryByLabelText(/Start from a LinkedIn profile/)).toBeNull();
  });
});
