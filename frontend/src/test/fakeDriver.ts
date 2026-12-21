import type { Config, DriveStep, Driver, PopoverDOM, PopoverPatch } from "driver.js";

/**
 * Stand-in for driver.js in jsdom (no layout, no top layer). `highlight()`
 * renders the popover as plain DOM with the same buttons and hooks, so tests
 * drive the tour the way a user would. Esc goes through onDestroyStarted.
 */
export function driver(config: Config = {}): Driver {
  let step: DriveStep | null = null;
  let root: HTMLElement | null = null;

  const opts = (reason?: string) => ({ config, state: {}, driver: api, index: undefined, reason }) as never;

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && step && config.allowClose !== false) config.onDestroyStarted?.(undefined, step, opts("escape"));
  };

  const render = () => {
    root?.remove();
    root = null;
    if (!step) return;
    const p = step.popover ?? {};
    const el = document.createElement("div");
    el.setAttribute("role", "dialog");
    el.className = `driver-popover ${p.popoverClass ?? ""}`;
    const title = document.createElement("h2");
    title.textContent = p.title ?? "";
    const description = document.createElement("div");
    description.textContent = p.description ?? "";
    const instruction = document.createElement("p");
    instruction.textContent = p.instruction ?? "";
    const footer = document.createElement("div");
    const progress = document.createElement("span");
    progress.textContent = p.showProgress ? (p.progressText ?? "") : "";
    const nav = document.createElement("span");
    nav.className = "driver-popover-navigation-btns";
    footer.append(progress, nav);

    const shown = p.showButtons ?? [];
    const disabled = p.disableButtons ?? [];
    const button = (kind: "next" | "previous" | "close", text: string, onClick?: (typeof p)["onNextClick"]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      if (kind === "close") b.setAttribute("aria-label", p.closeBtnLabel ?? "Close");
      b.disabled = disabled.includes(kind);
      b.hidden = !shown.includes(kind);
      b.addEventListener("click", () => onClick?.(undefined, step!, opts()));
      return b;
    };
    const previousButton = button("previous", p.prevBtnText ?? "Previous", p.onPrevClick);
    const nextButton = button("next", p.nextBtnText ?? "Next", p.onNextClick);
    const closeButton = button("close", "×", p.onCloseClick);
    nav.append(previousButton, nextButton);
    el.append(closeButton, title, description, instruction, footer);
    document.body.append(el);
    root = el;
    p.onPopoverRender?.(
      { wrapper: el, title, description, footer, progress, previousButton, nextButton, closeButton, footerButtons: nav } as unknown as PopoverDOM,
      opts(),
    );
  };

  const api = {
    isActive: () => step !== null,
    highlight: (s: DriveStep) => {
      if (!step) document.addEventListener("keydown", onKey);
      step = s;
      render();
    },
    updatePopover: (patch?: PopoverPatch) => {
      if (!step) return;
      step = { ...step, popover: { ...step.popover, ...patch } };
      render();
    },
    nudge: () => {},
    refresh: () => {},
    destroy: () => {
      document.removeEventListener("keydown", onKey);
      step = null;
      render();
    },
  } as unknown as Driver;
  return api;
}
