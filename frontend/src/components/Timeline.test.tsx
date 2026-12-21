import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Interaction } from "../types";
import { chronological, COLLAPSED_COUNT, Timeline } from "./Timeline";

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

  describe("band scrolling", () => {
    afterEach(() => vi.restoreAllMocks());

    // Fake layout: 100px-wide items, 20px apart, in a 300px band whose box starts at x=50.
    function layout(band: HTMLElement, scrollLeft: number) {
      Object.defineProperty(band, "clientWidth", { configurable: true, value: 300 });
      Object.defineProperty(band, "scrollWidth", { configurable: true, value: 1000 });
      band.scrollLeft = scrollLeft;
      band.getBoundingClientRect = () => ({ left: 50, width: 300 }) as DOMRect;
      band.querySelectorAll<HTMLElement>("[data-id]").forEach((el, index) => {
        // Each item's <li> is its offsetParent, so offsetLeft would be 0 here.
        Object.defineProperty(el, "offsetLeft", { configurable: true, value: 0 });
        el.getBoundingClientRect = () => ({ left: 50 + index * 120 - band.scrollLeft, width: 100 }) as DOMRect;
      });
    }

    const many = Array.from({ length: 8 }, (_, n) =>
      makeInteraction({ id: `i${n}`, interaction_date: `2026-0${n + 1}-01T12:00:00Z` }),
    );

    it("centres the selected item relative to the band, whatever it is scrolled to", () => {
      const { container, rerender } = render(
        <Timeline interactions={many} selectedId={null} onSelect={() => {}} onLog={() => {}} />,
      );
      const band = container.querySelector<HTMLElement>(".timeline-band")!;
      const scrollTo = vi.fn();
      band.scrollTo = scrollTo as typeof band.scrollTo;

      layout(band, 0);
      rerender(<Timeline interactions={many} selectedId="i7" onSelect={() => {}} onLog={() => {}} />);
      // Item 7 sits at content x=840; centring a 100px item in 300px → 840 - 100 = 740 → clamped to 700.
      expect(scrollTo).toHaveBeenLastCalledWith({ left: 700, behavior: "auto" });

      layout(band, 700);
      rerender(<Timeline interactions={many} selectedId="i4" onSelect={() => {}} onLog={() => {}} />);
      // Item 4 at content x=480 → 480 - 100 = 380, independent of the current scrollLeft.
      expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 380 }));

      layout(band, 380);
      rerender(<Timeline interactions={many} selectedId="i0" onSelect={() => {}} onLog={() => {}} />);
      expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 0 }));
    });

    it("sets scrollLeft directly where scrollTo is missing", () => {
      const { container, rerender } = render(
        <Timeline interactions={many} selectedId={null} onSelect={() => {}} onLog={() => {}} />,
      );
      const band = container.querySelector<HTMLElement>(".timeline-band")!;
      (band as { scrollTo?: unknown }).scrollTo = undefined;
      layout(band, 0);
      rerender(<Timeline interactions={many} selectedId="i5" onSelect={() => {}} onLog={() => {}} />);
      expect(band.scrollLeft).toBe(500); // 600 - 100
    });
  });

  describe("on a small screen", () => {
    afterEach(() => vi.unstubAllGlobals());
    const small = () =>
      vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
          matches: query.includes("max-width"),
          addEventListener: () => {},
          removeEventListener: () => {},
        })),
      );
    const many = Array.from({ length: 8 }, (_, n) =>
      makeInteraction({ id: `i${n}`, message: `Note ${n}`, interaction_date: `2026-0${n + 1}-01T12:00:00Z` }),
    );

    it("shows the most recent entries until Show all", async () => {
      small();
      render(<Timeline interactions={many} selectedId="i7" onSelect={() => {}} onLog={() => {}} />);
      expect(items()).toHaveLength(COLLAPSED_COUNT);
      expect(screen.queryByText("Note 2")).not.toBeInTheDocument();
      expect(screen.getByText("Note 3")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Show all 8" }));
      expect(items()).toHaveLength(8);
      expect(screen.queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
      expect(items()).toHaveLength(COLLAPSED_COUNT);
      expect(screen.getByRole("button", { name: "Show all 8" })).toBeInTheDocument();
    });

    it("Show fewer moves the selection off an entry it hides", async () => {
      small();
      const onSelect = vi.fn();
      render(<Timeline interactions={many} selectedId="i1" onSelect={onSelect} onLog={() => {}} />);
      await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
      expect(onSelect).toHaveBeenCalledWith("i7");
    });

    it("shows everything when an older entry is selected", () => {
      small();
      render(<Timeline interactions={many} selectedId="i1" onSelect={() => {}} onLog={() => {}} />);
      expect(items()).toHaveLength(8);
    });

    it("doesn't collapse on wider screens", () => {
      render(<Timeline interactions={many} selectedId="i7" onSelect={() => {}} onLog={() => {}} />);
      expect(items()).toHaveLength(8);
      expect(screen.queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
    });
  });
});
