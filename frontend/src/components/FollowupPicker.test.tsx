import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { DEFAULT_FOLLOWUP, type FollowupValue } from "../lib/followup";
import { freezeTime } from "../test/fixtures";
import { FollowupPicker } from "./FollowupPicker";

function Harness({ anchor }: { anchor?: string }) {
  const [value, setValue] = useState<FollowupValue>(DEFAULT_FOLLOWUP);
  return <FollowupPicker value={value} onChange={setValue} anchor={anchor} />;
}

describe("FollowupPicker", () => {
  freezeTime();

  it("defaults to 6 months and says when the email goes out", () => {
    render(<Harness />);
    expect(screen.getByRole("radio", { name: "6 months" })).toBeChecked();
    expect(screen.getByText(/We'll email you on Jul 14, 2027/)).toBeInTheDocument();
  });

  it("offers a date between tomorrow and two years out for a custom date", async () => {
    render(<Harness />);
    expect(screen.queryByLabelText("Follow-up date")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Custom date" }));

    const input = screen.getByLabelText("Follow-up date");
    expect(input).toHaveAttribute("min", "2027-01-16");
    expect(input).toHaveAttribute("max", "2029-01-14");
  });

  it("says no email is sent for no reminder", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("radio", { name: "No reminder" }));
    expect(screen.getByText("No reminder will be sent.")).toBeInTheDocument();
  });

  it("counts presets from the anchor date", () => {
    render(<Harness anchor="2026-12-15" />);
    expect(screen.getByText(/We'll email you on Jun 13, 2027/)).toBeInTheDocument();
  });

  it("says a date that has passed will be due now", async () => {
    render(<Harness anchor="2026-03-01" />);
    expect(screen.getByText("That date has passed, so this follow-up will be due now.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "12 months" }));
    expect(screen.getByText(/We'll email you on Feb 24, 2027/)).toBeInTheDocument();
  });
});
