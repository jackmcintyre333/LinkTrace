import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Interaction } from "../types";
import { chronological, Timeline } from "./Timeline";

function makeInteraction(overrides: Partial<Interaction> = {}): Interaction {
  return {
    id: "i1",
    connection_id: "c1",
    interaction_type: "call",
    direction: "outbound",
    outreach_method: null,
    message: null,
    interaction_date: "2026-06-01T12:00:00Z",
    followup_reminder_date: null,
    status_from: null,
    status_to: null,
    created_at: "2026-06-01T12:00:00Z",
    ...overrides,
  };
}

// Newest first, as the API returns them.
const fromApi = [
  makeInteraction({ id: "new", interaction_type: "meeting", message: "Lunch\nsecond line", interaction_date: "2026-09-01T12:00:00Z" }),
  makeInteraction({ id: "mid", interaction_type: "email", interaction_date: "2026-07-01T12:00:00Z" }),
  makeInteraction({
    id: "added",
    interaction_type: "status_change",
    status_to: "pending",
    interaction_date: "2026-05-01T12:00:00Z",
  }),
];

function Harness({ onLog = () => {} }: { onLog?: () => void }) {
  const items = chronological(fromApi);
  const [selected, setSelected] = useState(items[items.length - 1].id);
  return <Timeline interactions={items} selectedId={selected} onSelect={setSelected} onLog={onLog} />;
}

const items = () => screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"));

describe("Timeline", () => {
  it("lists oldest to newest and ends with the Log button", () => {
    render(<Harness />);
    const labels = items().map((b) => b.textContent);
    expect(labels[0]).toMatch(/^Added/);
    expect(labels[1]).toMatch(/^Email/);
    expect(labels[2]).toMatch(/^Meeting/);
    const all = screen.getAllByRole("button");
    expect(all[all.length - 1]).toHaveTextContent("Log");
  });

  it("shows the first line of notes only", () => {
    render(<Harness />);
    expect(screen.getByText("Lunch")).toBeInTheDocument();
    expect(screen.queryByText(/second line/)).not.toBeInTheDocument();
  });

  it("selects with clicks and arrow keys, with one tab stop", async () => {
    render(<Harness />);
    const [added, email, meeting] = items();
    expect(meeting).toHaveAttribute("aria-pressed", "true");
    expect(items().filter((b) => b.tabIndex === 0)).toEqual([meeting]);

    await userEvent.click(email);
    expect(email).toHaveAttribute("aria-pressed", "true");
    expect(meeting).toHaveAttribute("aria-pressed", "false");

    await userEvent.keyboard("{ArrowLeft}");
    expect(added).toHaveAttribute("aria-pressed", "true");
    expect(added).toHaveFocus();

    await userEvent.keyboard("{End}");
    expect(meeting).toHaveAttribute("aria-pressed", "true");
    expect(meeting).toHaveFocus();
  });

  it("calls onLog from the end cap", async () => {
    const onLog = vi.fn();
    render(<Harness onLog={onLog} />);
    await userEvent.click(screen.getByRole("button", { name: "Log" }));
    expect(onLog).toHaveBeenCalled();
  });

  it("shows a hint when nothing is logged yet", () => {
    render(<Timeline interactions={[fromApi[2]]} selectedId="added" onSelect={() => {}} onLog={() => {}} />);
    expect(screen.getByText(/Nothing logged yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log" })).toBeInTheDocument();
  });
});
