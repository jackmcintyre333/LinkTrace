import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LINKEDIN_NOTE_LIMIT, MESSAGE_TEMPLATES, fillTemplate, type MessageTemplate } from "../lib/messageTemplates";
import type { Connection } from "../types";
import { Icon } from "./Icon";

interface MessageDrafterProps {
  connection: Connection;
  /** The signed-in user's name for the sign-off; left as "[Your name]" when missing. */
  senderName?: string | null;
}

type Feedback = "body" | "subject" | "manual" | null;

const FEEDBACK_TEXT: Record<Exclude<Feedback, null>, string> = {
  body: "Copied",
  subject: "Subject copied",
  manual: "Press Ctrl/⌘+C to copy",
};

/** Categories in first-seen order, each with its templates. */
const GROUPS = MESSAGE_TEMPLATES.reduce<Map<string, MessageTemplate[]>>((groups, t) => {
  groups.set(t.category, [...(groups.get(t.category) ?? []), t]);
  return groups;
}, new Map());

function findTemplate(id: string): MessageTemplate {
  return MESSAGE_TEMPLATES.find((t) => t.id === id) ?? MESSAGE_TEMPLATES[0];
}

/**
 * Pick a preset follow-up message, edit it, and copy it to paste elsewhere.
 * Nothing is saved: the draft lives only in this card.
 */
export function MessageDrafter({ connection, senderName }: MessageDrafterProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState(MESSAGE_TEMPLATES[0].id);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const { first_name, last_name, company, job_title } = connection;
  const vars = useMemo(
    () => ({ firstName: first_name, lastName: last_name, company, jobTitle: job_title, myName: senderName }),
    [first_name, last_name, company, job_title, senderName],
  );
  const fill = (tid: string) => fillTemplate(findTemplate(tid), vars);

  const [draft, setDraft] = useState(() => fill(templateId));
  // What the draft was filled with, to tell whether the user has edited it.
  const [base, setBase] = useState(draft);
  const edited = draft.subject !== base.subject || draft.body !== base.body;

  const load = (tid: string) => {
    const filled = fill(tid);
    setTemplateId(tid);
    setDraft(filled);
    setBase(filled);
    setPendingId(null);
    setFeedback(null);
  };

  // Re-fill for a different person; for the same person, only if untouched.
  const lastConnectionId = useRef(connection.id);
  useEffect(() => {
    const switched = lastConnectionId.current !== connection.id;
    lastConnectionId.current = connection.id;
    if (switched || !edited) load(templateId);
  }, [connection.id, vars]); // Only when the person's details change.

  useEffect(() => () => clearTimeout(timer.current), []);

  const flash = (next: Feedback) => {
    setFeedback(next);
    clearTimeout(timer.current);
    if (next !== "manual") timer.current = setTimeout(() => setFeedback(null), 2000);
  };

  const copy = async (text: string, which: "body" | "subject", el: HTMLInputElement | HTMLTextAreaElement | null) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      flash(which);
    } catch {
      // Select the text so the user can copy it themselves.
      el?.focus();
      el?.select();
      flash("manual");
    }
  };

  const chooseTemplate = (tid: string) => {
    if (tid === templateId) return;
    if (edited) setPendingId(tid);
    else load(tid);
  };

  const chars = draft.body.length;
  const overLimit = chars > LINKEDIN_NOTE_LIMIT;
  const panelId = `${id}-panel`;

  return (
    <section className="card" aria-labelledby={`${id}-heading`}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4">
        <div className="min-w-0">
          <h2 id={`${id}-heading`} className="eyebrow">
            Draft a message
          </h2>
          {!open && <p className="mt-1.5 text-sm text-ink-2">Start from a short template, personalise it, then copy.</p>}
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className={`btn btn-sm shrink-0 ${open ? "btn-ghost" : "btn-secondary"}`}
        >
          {open ? (
            "Hide"
          ) : (
            <>
              <Icon name="mail" className="size-3.5" />
              Write
            </>
          )}
        </button>
      </div>

      {open && (
        <div id={panelId} className="space-y-4 border-t border-line px-5 pt-4 pb-5">
          <div>
            <label htmlFor={`${id}-template`} className="label">
              Template
            </label>
            <select
              id={`${id}-template`}
              value={templateId}
              onChange={(e) => chooseTemplate(e.target.value)}
              className="input text-sm"
            >
              {[...GROUPS].map(([category, templates]) => (
                <optgroup key={category} label={category}>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {pendingId && (
            <div role="alert" className="rounded-xl border border-mark bg-mark-soft/60 px-3.5 py-3 text-sm">
              <p className="text-ink">Replace your edits with “{findTemplate(pendingId).name}”?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => load(pendingId)} className="btn btn-primary btn-sm">
                  Replace
                </button>
                <button type="button" onClick={() => setPendingId(null)} className="btn btn-ghost btn-sm">
                  Keep editing
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-end justify-between gap-2">
              <label htmlFor={`${id}-subject`} className="label">
                Subject
              </label>
              <button
                type="button"
                onClick={() => void copy(draft.subject, "subject", subjectRef.current)}
                className="btn btn-ghost btn-sm -mr-2"
              >
                Copy subject
              </button>
            </div>
            <input
              id={`${id}-subject`}
              ref={subjectRef}
              type="text"
              value={draft.subject}
              onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
              className="input mt-1 text-sm"
            />
          </div>

          <div>
            <div className="flex items-end justify-between gap-2">
              <label htmlFor={`${id}-body`} className="label">
                Message
              </label>
              <span
                id={`${id}-count`}
                className={`text-[13px] tabular-nums ${overLimit ? "font-medium text-danger" : "text-ink-3"}`}
              >
                {chars} / {LINKEDIN_NOTE_LIMIT}
                {overLimit && " · over LinkedIn's limit"}
              </span>
            </div>
            <textarea
              id={`${id}-body`}
              ref={bodyRef}
              rows={5}
              value={draft.body}
              aria-describedby={`${id}-count ${id}-hint`}
              onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
              className="input resize-y text-sm leading-relaxed"
            />
            <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-ink-3">
              Replace the [bracketed] bits with something personal. LinkedIn notes max out at {LINKEDIN_NOTE_LIMIT}{" "}
              characters.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copy(draft.body, "body", bodyRef.current)}
              className="btn btn-primary btn-sm"
            >
              <Icon name={feedback === "body" ? "check" : "mail"} className="size-3.5" />
              Copy
            </button>
            <button
              type="button"
              onClick={() => load(templateId)}
              disabled={!edited}
              className="btn btn-ghost btn-sm"
            >
              Reset
            </button>
            <p aria-live="polite" className="ml-auto text-[13px] text-ink-3">
              {feedback && FEEDBACK_TEXT[feedback]}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
