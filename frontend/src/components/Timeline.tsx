import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { formatDate } from "../lib/utils";
import type { Interaction, InteractionType } from "../types";
import { Icon } from "./Icon";
import { STATUS_LABELS } from "./StatusBadge";

export const INTERACTION_LABELS: Record<InteractionType, string> = {
  outreach: "Outreach",
  linkedin: "LinkedIn",
  email: "Email",
  call: "Call",
  meeting: "Meeting",
  message: "Message",
  other: "Other",
  status_change: "Status change",
};

export const isSystemEntry = (i: Interaction) => i.interaction_type === "status_change";

/** Short marker label for a system entry: "Added" or "→ Connected". */
export function systemLabel(i: Interaction): string {
  if (!i.status_from) return "Added";
  return i.status_to ? `→ ${STATUS_LABELS[i.status_to]}` : "Status change";
}

/** Oldest first, so the timeline reads left to right. */
export function chronological(interactions: Interaction[]): Interaction[] {
  return [...interactions].sort(
    (a, b) =>
      new Date(a.interaction_date).getTime() - new Date(b.interaction_date).getTime() ||
      a.created_at.localeCompare(b.created_at),
  );
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Below Tailwind's `sm` breakpoint (40rem). False where matchMedia is missing (tests, SSR). */
const SMALL_QUERY = "(max-width: 39.99rem)";
export function useIsSmallScreen(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = typeof window !== "undefined" ? window.matchMedia?.(SMALL_QUERY) : undefined;
      mq?.addEventListener?.("change", onChange);
      return () => mq?.removeEventListener?.("change", onChange);
    },
    () => typeof window !== "undefined" && !!window.matchMedia?.(SMALL_QUERY)?.matches,
    () => false,
  );
}

/** How many recent entries the vertical (small-screen) list shows before "Show all". */
export const COLLAPSED_COUNT = 5;

interface TimelineProps {
  /** Oldest first. */
  interactions: Interaction[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLog: () => void;
}

/**
 * The person's history as a horizontal band (a vertical list on small screens).
 * Items are buttons; arrow keys move the selection.
 */
export function Timeline({ interactions, selectedId, onSelect, onLog }: TimelineProps) {
  const bandRef = useRef<HTMLDivElement>(null);
  const hasLogged = interactions.some((i) => !isSystemEntry(i));

  const small = useIsSmallScreen();
  const [showAll, setShowAll] = useState(false);
  const scrolledOnce = useRef(false);

  // Keep the selected item centred in the band. Only the band scrolls, never the page.
  // Measure against the band itself: the item's offsetParent is its own <li>.
  useEffect(() => {
    const band = bandRef.current;
    if (!band || !selectedId) return;
    const el = band.querySelector<HTMLElement>(`[data-id="${selectedId}"]`);
    if (!el || band.scrollWidth <= band.clientWidth) return;
    const bandBox = band.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const max = band.scrollWidth - band.clientWidth;
    const left = Math.min(
      max,
      Math.max(0, band.scrollLeft + box.left - bandBox.left - (band.clientWidth - box.width) / 2),
    );
    // Jump on first paint; glide afterwards (unless reduced motion).
    const smooth = scrolledOnce.current && !prefersReducedMotion();
    scrolledOnce.current = true;
    if (typeof band.scrollTo === "function") band.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
    else band.scrollLeft = left;
  }, [selectedId, interactions]);

  const handleKeyDown = (e: KeyboardEvent<HTMLOListElement>) => {
    if (interactions.length === 0) return;
    const index = interactions.findIndex((i) => i.id === selectedId);
    let next: number;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowUp":
        next = Math.max(0, index - 1);
        break;
      case "ArrowRight":
      case "ArrowDown":
        next = Math.min(interactions.length - 1, index + 1);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = interactions.length - 1;
        break;
      default:
        return;
    }
    // Only handle keys while focus is on an item, not the "+ Log" button.
    if (!(e.target as HTMLElement).dataset.id) return;
    e.preventDefault();
    const id = interactions[next].id;
    onSelect(id);
    bandRef.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus();
  };

  // Small screens: only the most recent entries until "Show all" (or a hidden item is selected).
  const selectedIndex = interactions.findIndex((i) => i.id === selectedId);
  const hiddenCount = Math.max(0, interactions.length - COLLAPSED_COUNT);
  const collapsible = small && hiddenCount > 0;
  const collapsed = collapsible && !showAll && (selectedIndex < 0 || selectedIndex >= hiddenCount);
  const showFewer = () => {
    setShowAll(false);
    // Don't leave the selection on an entry that's about to be hidden.
    if (selectedIndex >= 0 && selectedIndex < hiddenCount) onSelect(interactions[interactions.length - 1].id);
  };
  const visible = collapsed ? interactions.slice(hiddenCount) : interactions;
  // Roving tab stop: only the selected item (or the first shown) is in the tab order.
  const tabStop = visible.some((i) => i.id === selectedId) ? selectedId : visible[0]?.id;

  return (
    <div ref={bandRef} className="timeline-band">
      {collapsed ? (
        <button type="button" onClick={() => setShowAll(true)} className="timeline-show-all link">
          Show all {interactions.length}
        </button>
      ) : (
        collapsible && (
          <button type="button" onClick={showFewer} className="timeline-show-all link">
            Show fewer
          </button>
        )
      )}
      <ol className="timeline" aria-label="Interactions, oldest first" onKeyDown={handleKeyDown}>
        {visible.map((i) => {
          const selected = i.id === selectedId;
          const common = {
            type: "button" as const,
            "data-id": i.id,
            "aria-pressed": selected,
            tabIndex: i.id === tabStop ? 0 : -1,
            onClick: () => onSelect(i.id),
          };
          return isSystemEntry(i) ? (
            <li key={i.id} className="timeline-item timeline-item-system">
              <button {...common} className="timeline-marker">
                <span aria-hidden="true" className="timeline-dot" />
                <span className="text-xs font-medium">{systemLabel(i)}</span>
                <time dateTime={i.interaction_date} className="text-[11px] text-ink-3 tabular-nums">
                  {formatDate(i.interaction_date)}
                </time>
              </button>
            </li>
          ) : (
            <li key={i.id} className="timeline-item">
              <button {...common} className="timeline-card">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium">{INTERACTION_LABELS[i.interaction_type]}</span>
                  <time dateTime={i.interaction_date} className="text-xs text-ink-3 tabular-nums">
                    {formatDate(i.interaction_date)}
                  </time>
                </span>
                <span className="mt-1 block truncate text-[13px] text-ink-2">
                  {i.message?.split("\n")[0].trim() || <span className="text-ink-3">No notes</span>}
                </span>
              </button>
            </li>
          );
        })}
        {!hasLogged && (
          <li className="timeline-item timeline-hint text-sm text-ink-3">
            Nothing logged yet. Your first conversation goes here.
          </li>
        )}
        <li className="timeline-item">
          <button type="button" onClick={onLog} className="btn btn-secondary btn-sm timeline-log">
            <Icon name="plus" className="size-3.5" />
            Log
          </button>
        </li>
      </ol>
    </div>
  );
}
