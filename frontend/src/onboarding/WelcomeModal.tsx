import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

interface WelcomeModalProps {
  onStart: () => void;
  /** "Skip for now", or Esc. Counts as skipping the tour. */
  onSkip: () => void;
}

/** The tour's first step: what LinkTrace is for, then Start tour or Skip. */
export function WelcomeModal({ onStart, onSkip }: WelcomeModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const onSkipRef = useRef(onSkip);
  useEffect(() => {
    onSkipRef.current = onSkip;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const cancel = (e: Event) => {
      e.preventDefault();
      onSkipRef.current();
    };
    dialog.addEventListener("cancel", cancel);
    return () => dialog.removeEventListener("cancel", cancel);
  }, []);

  return createPortal(
    <dialog ref={ref} aria-labelledby={titleId} aria-describedby={descId} className="modal lt-welcome">
      <svg viewBox="0 0 32 32" aria-hidden="true" className="size-12">
        <rect width="32" height="32" rx="8" className="fill-accent" />
        <circle cx="12" cy="16" r="5.5" fill="none" strokeWidth="2.5" className="stroke-on-accent" />
        <circle cx="20" cy="16" r="5.5" fill="none" strokeWidth="2.5" stroke="#f4dc8a" />
      </svg>
      <p className="eyebrow mt-6">Welcome to LinkTrace</p>
      <h2 id={titleId} className="mt-2 font-display text-[2rem] leading-[1.15] font-medium text-balance sm:text-4xl">
        A ledger for the people you know.
      </h2>
      <div id={descId} className="mt-4 space-y-2 text-[15px] text-pretty text-ink-2">
        <p>
          Note who you've met and how you know them. LinkTrace keeps track of when you last spoke and
          tells you when it's time to reach out again.
        </p>
        <p>The tour takes about two minutes and ends with your first person in the ledger.</p>
      </div>
      <div className="mt-8 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onSkip} className="btn btn-ghost">
          Skip for now
        </button>
        <button type="button" onClick={onStart} className="btn btn-primary" autoFocus>
          Start tour
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
