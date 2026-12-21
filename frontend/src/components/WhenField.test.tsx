import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { freezeTime } from "../test/fixtures";
import { WhenField } from "./WhenField";

function Harness({ initial = "2027-01-15" }: { initial?: string }) {
  const [day, setDay] = useState(initial);
  return (
    <>
      <WhenField value={day} onChange={setDay} />
      <output data-testid="day">{day}</output>
    </>
  );
}

describe("WhenField", () => {
  freezeTime();

  it("starts on Today and switches to Yesterday", async () => {
    render(<Harness />);
    expect(screen.getByRole("radio", { name: "Today" })).toBeChecked();
    expect(screen.queryByLabelText("Date")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Yesterday" }));
    expect(screen.getByTestId("day")).toHaveTextContent("2027-01-14");
  });

  it("picks any past date, but not a future one", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("radio", { name: "Pick a date" }));
    const input = screen.getByLabelText("Date");
    expect(input).toHaveAttribute("max", "2027-01-15");
    expect(input).toHaveValue("2027-01-15");
    await userEvent.clear(input);
    await userEvent.type(input, "2025-05-02");
    expect(screen.getByTestId("day")).toHaveTextContent("2025-05-02");
  });

  it("opens on Pick a date for an older day", () => {
    render(<Harness initial="2026-11-03" />);
    expect(screen.getByRole("radio", { name: "Pick a date" })).toBeChecked();
    expect(screen.getByLabelText("Date")).toHaveValue("2026-11-03");
  });
});
