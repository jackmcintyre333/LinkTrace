import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { driver, type AllowedButtons, type Driver, type DriveStep, type PopoverDOM } from "driver.js";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { OnboardingOutcome } from "../types";
import { PageChange } from "./PageChange";
import { buildSteps, sectionFor, type FormSnapshot, type StepId, type TourStep } from "./steps";
import { WelcomeModal } from "./WelcomeModal";

export const STORAGE_KEY = "linktrace_onboarding";
/** How long a step waits for its element before moving on without it. */
export const ANCHOR_TIMEOUT_MS = 5000;
const DESKTOP = "(min-width: 1024px)";
/**
 * The "People → Import" card between tabs: how long it stays up, and when the
 * page underneath switches. Tests set it to 0 to skip the wait.
 */
export const tourTiming = { pageChangeMs: 1600 };
const NAVIGATE_AT = 0.45;

interface Saved {
  active: boolean;
  stepIndex: number;
  stepId: StepId;
  userId: string;
}

interface OnboardingContextValue {
  active: boolean;
  stepId: StepId | null;
  stepIndex: number;
  /** Replay from the welcome modal, whether or not it was done before. */
  startTour: () => void;
  /** The Add person form reports its values so the tour can react to them. */
  reportForm: (form: FormSnapshot) => void;
  /** The Add person form saved: the tour moves to its last step. */
  connectionCreated: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

/** The tour, or null outside the signed-in app (e.g. in a component test). */
export function useOnboarding(): OnboardingContextValue | null {
  return useContext(OnboardingContext);
}

function readSaved(userId: string): Saved | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as Saved | null;
    return saved?.active && saved.userId === userId ? saved : null;
  } catch {
    return null;
  }
}

function useIsDesktop(): boolean {
  const query = () => (typeof window.matchMedia === "function" ? window.matchMedia(DESKTOP).matches : true);
  const [desktop, setDesktop] = useState(query);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(DESKTOP);
    const onChange = () => setDesktop(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return desktop;
}

const anchorSelector = (name: string) => `[data-tour="${name}"]`;

/** Resolves with the first of `names` to appear, or null after `timeout`. */
function waitForAnchor(names: string[], timeout: number, signal: AbortSignal): Promise<{ name: string; el: Element } | null> {
  const find = () => {
    for (const name of names) {
      const el = document.querySelector(anchorSelector(name));
      if (el) return { name, el };
    }
    return null;
  };
  return new Promise((resolve) => {
    const found = find();
    if (found) return resolve(found);
    const done = (result: { name: string; el: Element } | null) => {
      observer.disconnect();
      window.clearTimeout(timer);
      resolve(result);
    };
    const observer = new MutationObserver(() => {
      const el = find();
      if (el) done(el);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => done(null), timeout);
    signal.addEventListener("abort", () => done(null));
  });
}

/** A thin bar across the top of the footer; no "3 of 19", which made the tour feel long. */
function setProgressBar(popover: PopoverDOM, done: number, total: number) {
  let bar = popover.footer.querySelector<HTMLElement>(".lt-tour-progress");
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "lt-tour-progress";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", "Tour progress");
    bar.append(document.createElement("span"));
    popover.footer.prepend(bar);
  }
  const pct = total > 0 ? Math.round((done / total) * 100) : 100;
  bar.setAttribute("aria-valuenow", String(pct));
  bar.firstElementChild!.setAttribute("style", `width: ${pct}%`);
}

/** "Skip tour" sits in every popover's footer, under the progress bar. */
function addSkipLink(popover: PopoverDOM, onSkip: () => void) {
  if (popover.footer.querySelector(".lt-tour-skip")) return;
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "lt-tour-skip";
  skip.textContent = "Skip tour";
  skip.addEventListener("click", onSkip);
  popover.footer.insertBefore(skip, popover.footer.querySelector(".driver-popover-navigation-btns"));
}

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const desktop = useIsDesktop();
  const userId = user?.id ?? "";

  const [form, setForm] = useState<FormSnapshot | null>(null);
  const steps = useMemo(() => buildSteps(form), [form]);

  const [stepId, setStepId] = useState<StepId | null>(() => {
    const saved = readSaved(userId);
    if (saved) {
      const ids = buildSteps(null).map((s) => s.id);
      // Branch-only steps (first interaction, follow-up) need the form re-filled.
      return ids.includes(saved.stepId) ? saved.stepId : "form-status";
    }
    return user && user.onboarding_completed_at === null ? "welcome" : null;
  });

  const index = stepId ? steps.findIndex((s) => s.id === stepId) : -1;
  const step: TourStep | undefined = steps[index];
  const total = steps.length - 1; // the welcome modal isn't numbered

  // A branch step whose branch went away (status changed back): rejoin at the fork.
  useEffect(() => {
    if (stepId && index === -1) setStepId("form-status");
  }, [stepId, index]);

  // Remember where we are, so a refresh carries on from the same step.
  useEffect(() => {
    if (stepId === null) sessionStorage.removeItem(STORAGE_KEY);
    else {
      const saved: Saved = { active: true, stepIndex: index, stepId, userId };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    }
  }, [stepId, index, userId]);

  const driverRef = useRef<Driver | null>(null);
  const shownRef = useRef<StepId | null>(null);
  const directionRef = useRef<1 | -1>(1);
  // Esc can reach driver.js more than once; record the outcome only once.
  const finishedRef = useRef(false);

  const [pageChange, setPageChange] = useState<{ from: string; to: string } | null>(null);
  const pageChangeUntil = useRef(0);

  const destroyDriver = useCallback(() => {
    shownRef.current = null;
    driverRef.current?.destroy();
    driverRef.current = null;
  }, []);

  const finish = useCallback(
    (outcome: OnboardingOutcome) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      const at = Math.max(index, 0);
      destroyDriver();
      setPageChange(null);
      setStepId(null);
      sessionStorage.removeItem(STORAGE_KEY);
      api
        .completeOnboarding(outcome, at)
        .then(updateUser)
        // Not worth interrupting anyone over; it'll show again next session.
        .catch(() => {});
    },
    [index, destroyDriver, updateUser],
  );

  const goTo = useCallback(
    (to: number) => {
      const target = steps[to];
      if (!target) return;
      directionRef.current = to < index ? -1 : 1;
      setStepId(target.id);
    },
    [steps, index],
  );

  const next = useCallback(() => {
    if (!step) return;
    if (step.final) return finish("completed");
    if (step.requires && !step.requires.check(form ?? {})) {
      driverRef.current?.nudge(step.requires.hint);
      return;
    }
    goTo(index + 1);
  }, [step, form, index, goTo, finish]);

  const back = useCallback(() => {
    if (index > 1) goTo(index - 1);
  }, [index, goTo]);

  // Whatever the user's on when they skip; Esc on the last step counts as done.
  const skip = useCallback(() => finish(step?.final ? "completed" : "skipped"), [step, finish]);

  // driver.js keeps the callbacks it was given, so route them through a ref.
  const actions = useRef({ next, back, skip });
  useEffect(() => {
    actions.current = { next, back, skip };
  });

  const dynamic = useCallback(
    (s: TourStep) => {
      const blocked = !!s.requires && !s.requires.check(form ?? {});
      const disableButtons: AllowedButtons[] = [];
      if (blocked) disableButtons.push("next");
      if (index <= 1) disableButtons.push("previous");
      return {
        nextBtnText: s.final ? "Finish" : "Next",
        disableButtons,
        instruction: blocked ? s.requires!.hint : "",
      };
    },
    [form, index],
  );
  const dynamicRef = useRef(dynamic);
  useEffect(() => {
    dynamicRef.current = dynamic;
  });

  // Show the current step: go to its page, wait for its element, highlight it.
  useEffect(() => {
    if (!step || step.id === "welcome") {
      destroyDriver();
      return;
    }
    if (step.route && pathname !== step.route) {
      destroyDriver();
      const route = step.route;
      const from = sectionFor(pathname);
      const to = sectionFor(route);
      const ms = tourTiming.pageChangeMs;
      if (!from || !to || from === to || ms <= 0) {
        navigate(route);
        return;
      }
      // Moving to another tab: show the card, switch the page behind it.
      setPageChange({ from, to });
      pageChangeUntil.current = Date.now() + ms;
      const timer = window.setTimeout(() => navigate(route), ms * NAVIGATE_AT);
      return () => window.clearTimeout(timer);
    }

    const controller = new AbortController();
    const names = step.anchors?.map((a) => (step.nav && !desktop ? `${a}-mobile` : a));
    const show = (found: { name: string; el: Element } | null) => {
      if (controller.signal.aborted) return;
      if (names && !found) {
        // Its element never showed up: carry on rather than hang.
        const to = index + directionRef.current;
        if (to >= 1 && to < steps.length) setStepId(steps[to].id);
        else directionRef.current = 1;
        return;
      }
      const copy = (found && step.alt?.[found.name]) || step;
      const classes = ["lt-tour"];
      if (found && !desktop && found.name.endsWith("-mobile") && !step.mobileTop) classes.push("lt-tour-top");
      const drv =
        driverRef.current ??
        driver({
          allowClose: true,
          overlayClickBehavior: "none",
          overlayColor: "#14120e",
          overlayOpacity: 0.55,
          stagePadding: 8,
          stageRadius: 14,
          popoverOffset: 14,
          focus: "popover",
          onDestroyStarted: (_el, _step, opts) => {
            if (opts.reason === "escape" || opts.reason === "close" || opts.reason === "overlay") {
              actions.current.skip();
            }
          },
        });
      driverRef.current = drv;
      const highlight: DriveStep = {
        element: found?.el,
        // Phones: the popover is a bottom sheet, so keep the element near the top.
        scrollIntoView: desktop ? { block: "center" } : { block: "start" },
        popover: {
          title: copy.title,
          description: copy.description,
          showButtons: step.final ? ["next", "close"] : step.waitForUser ? ["previous", "close"] : ["next", "previous", "close"],
          showProgress: false,
          prevBtnText: "Back",
          closeBtnLabel: "Close tour",
          popoverClass: classes.join(" "),
          ...dynamicRef.current(step),
          onNextClick: () => actions.current.next(),
          onPrevClick: () => actions.current.back(),
          onCloseClick: () => actions.current.skip(),
          onPopoverRender: (popover) => {
            // Sidebar steps are titled with the tab already.
            const section = step.nav ? null : sectionFor(step.route);
            if (section && !popover.wrapper.querySelector(".lt-tour-section")) {
              const label = document.createElement("p");
              label.className = "lt-tour-section";
              label.textContent = section;
              popover.wrapper.insertBefore(label, popover.title);
            }
            setProgressBar(popover, index, total);
            if (!step.final) addSkipLink(popover, () => actions.current.skip());
          },
        },
      };
      drv.highlight(highlight);
      shownRef.current = step.id;
    };

    // Hold the popover back until the page-change card has gone.
    let wait: number | undefined;
    const showAfterCard = (found: { name: string; el: Element } | null) => {
      const delay = pageChangeUntil.current - Date.now();
      if (delay <= 0) return show(found);
      wait = window.setTimeout(() => show(found), delay);
    };
    if (names) void waitForAnchor(names, ANCHOR_TIMEOUT_MS, controller.signal).then(showAfterCard);
    else showAfterCard(null);
    return () => {
      controller.abort();
      window.clearTimeout(wait);
    };
    // Re-run only when the step or page changes; form edits patch the popover below.
  }, [stepId, pathname, desktop]);

  // Typing in the form changes "Skip" to "Next" and unblocks the contact step.
  const live = step ? dynamic(step) : null;
  const liveKey = JSON.stringify(live);
  useEffect(() => {
    if (!step || !live || shownRef.current !== step.id || !driverRef.current) return;
    driverRef.current.updatePopover(live);
  }, [liveKey]);

  useEffect(() => {
    if (!pageChange) return;
    const timer = window.setTimeout(() => setPageChange(null), Math.max(0, pageChangeUntil.current - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pageChange]);

  // Leaving the signed-in app (sign out) takes the overlay with it.
  useEffect(() => destroyDriver, [destroyDriver]);

  const startTour = useCallback(() => {
    destroyDriver();
    setPageChange(null);
    pageChangeUntil.current = 0;
    setForm(null);
    finishedRef.current = false;
    directionRef.current = 1;
    setStepId("welcome");
  }, [destroyDriver]);

  const connectionCreated = useCallback(() => {
    setStepId((current) => (current?.startsWith("form-") ? "done" : current));
  }, []);

  const value = useMemo<OnboardingContextValue>(
    () => ({ active: stepId !== null, stepId, stepIndex: index, startTour, reportForm: setForm, connectionCreated }),
    [stepId, index, startTour, connectionCreated],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
      {pageChange && <PageChange {...pageChange} ms={tourTiming.pageChangeMs} />}
      {stepId === "welcome" && (
        <WelcomeModal
          onStart={() => {
            directionRef.current = 1;
            setStepId(steps[1].id);
          }}
          onSkip={() => finish("skipped")}
        />
      )}
    </OnboardingContext.Provider>
  );
}
