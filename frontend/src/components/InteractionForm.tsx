import { useId, useState, type FormEvent, type Ref } from "react";
import { DEFAULT_FOLLOWUP, followupIso, localDay, utcOffsetMinutes, whenIso, type FollowupValue } from "../lib/followup";
import { formatDay } from "../lib/utils";
import type { Interaction, InteractionCreate, LoggableInteractionType } from "../types";
import { FollowupPicker } from "./FollowupPicker";
import { Alert, Choice } from "./ui";
import { WhenField } from "./WhenField";

export const INTERACTION_TYPES: { value: LoggableInteractionType; label: string }[] = [
  { value: "outreach", label: "Outreach" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "email", label: "Email" },
  { value: "call", label: "Call" },
  { value: "meeting", label: "Meeting" },
  { value: "message", label: "Message" },
  { value: "other", label: "Other" },
];

const OUTREACH_METHODS = ["LinkedIn", "Email", "Phone", "In person", "Referral", "Other"];

/** What the user types about one interaction, before it's turned into a request. */
export interface InteractionDraft {
  interaction_type: LoggableInteractionType;
  outreach_method: string;
  message: string;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
}

export function emptyDraft(): InteractionDraft {
  return { interaction_type: "outreach", outreach_method: "", message: "", day: localDay(new Date()) };
}

/** Type, When, Via and Notes: shared by the log form and "First interaction". */
export function InteractionFields({
  value,
  onChange,
  notesLabel = "Interaction notes",
}: {
  value: InteractionDraft;
  onChange: (value: InteractionDraft) => void;
  notesLabel?: string;
}) {
  const id = useId();
  const set = (changes: Partial<InteractionDraft>) => onChange({ ...value, ...changes });

  return (
    <>
      <Choice
        name={`${id}-type`}
        compact
        legend="What happened?"
        value={value.interaction_type}
        options={INTERACTION_TYPES}
        onChange={(interaction_type) => set({ interaction_type })}
      />

      <WhenField value={value.day} onChange={(day) => set({ day })} />

      <div>
        <label htmlFor={`${id}-via`} className="label">
          Via <span className="font-normal text-ink-3">(optional)</span>
        </label>
        <input
          id={`${id}-via`}
          list={`${id}-methods`}
          value={value.outreach_method}
          onChange={(e) => set({ outreach_method: e.target.value })}
          placeholder="LinkedIn, coffee, a mutual friend…"
          className="input"
        />
        <datalist id={`${id}-methods`}>
          {OUTREACH_METHODS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>

      <div>
        <label htmlFor={`${id}-notes`} className="label">
          {notesLabel}
        </label>
        <textarea
          id={`${id}-notes`}
          value={value.message}
          onChange={(e) => set({ message: e.target.value })}
          rows={3}
          placeholder="What did you talk about? Anything to follow up on?"
          className="input resize-y"
        />
      </div>
    </>
  );
}

interface InteractionFormProps {
  onSubmit: (data: InteractionCreate) => Promise<void>;
  /** Edit mode: prefilled, no follow-up picker, sends only the interaction's own fields. */
  initial?: Interaction;
  submitLabel?: string;
  onCancel?: () => void;
  personFirstName?: string;
  /** Show that logging this marks the person as connected. */
  willConnect?: boolean;
  /** Focus target for "+ Log": the selected interaction type. */
  autoFocusRef?: Ref<HTMLDivElement>;
  /** YYYY-MM-DD local day of the newest interaction. Logging an older one leaves the follow-up alone. */
  latestInteractionDay?: string;
  /** The connection's current follow-up (ISO), shown when it's left alone. */
  currentFollowup?: string | null;
}

function draftFrom(initial: Interaction): InteractionDraft {
  return {
    interaction_type: initial.interaction_type as LoggableInteractionType,
    outreach_method: initial.outreach_method ?? "",
    message: initial.message ?? "",
    day: localDay(new Date(initial.interaction_date)),
  };
}

export function InteractionForm({
  onSubmit,
  initial,
  submitLabel,
  onCancel,
  personFirstName,
  willConnect = false,
  autoFocusRef,
  latestInteractionDay,
  currentFollowup,
}: InteractionFormProps) {
  const editing = !!initial;
  const [draft, setDraft] = useState<InteractionDraft>(() => (initial ? draftFrom(initial) : emptyDraft()));
  const [followup, setFollowup] = useState<FollowupValue>(DEFAULT_FOLLOWUP);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped after a save so When goes back to Today.
  const [resetKey, setResetKey] = useState(0);
  // The server ignores the follow-up for an interaction older than the newest one.
  const older = !editing && !!latestInteractionDay && !!draft.day && draft.day < latestInteractionDay;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.day) {
      setError("Pick the date it happened.");
      return;
    }
    // An unchanged day keeps its original time, so editing notes doesn't reorder the timeline.
    const interaction_date =
      initial && draft.day === draftFrom(initial).day ? initial.interaction_date : whenIso(draft.day);
    const data: InteractionCreate = {
      interaction_type: draft.interaction_type,
      outreach_method: draft.outreach_method.trim() || null,
      message: draft.message.trim() || null,
      interaction_date,
    };
    // The server decides what counts as an older day, so tell it the user's time zone.
    if (!editing) data.utc_offset_minutes = utcOffsetMinutes(interaction_date);
    if (!editing && older) {
      Object.assign(data, { direction: "outbound", set_connection_followup: true });
    } else if (!editing) {
      const when = followupIso(followup, draft.day);
      if (when === undefined) {
        setError("Pick a follow-up date.");
        return;
      }
      // Logging always marks them connected and sets (or clears) the follow-up.
      Object.assign(data, {
        direction: "outbound",
        set_connection_followup: true,
        ...(when === null ? { clear_followup: true } : { followup_reminder_date: when }),
      });
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(data);
      if (!editing) {
        setDraft(emptyDraft());
        setFollowup(DEFAULT_FOLLOWUP);
        setResetKey((k) => k + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save interaction");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* "+ Log" focuses this wrapper (by ref, or by id in the log form); pass focus to the chosen chip. */}
      <div
        ref={autoFocusRef}
        id={editing ? undefined : "interaction-type"}
        tabIndex={-1}
        onFocus={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.querySelector<HTMLInputElement>("input:checked")?.focus();
        }}
        className="space-y-5 outline-none"
      >
        <InteractionFields key={resetKey} value={draft} onChange={setDraft} />
      </div>

      {!editing && older && (
        <p className="hint">
          {currentFollowup
            ? `Your follow-up stays on ${formatDay(localDay(new Date(currentFollowup)))}.`
            : "No follow-up is scheduled."}
        </p>
      )}

      {!editing && !older && (
        <FollowupPicker
          value={followup}
          onChange={setFollowup}
          anchor={draft.day}
          legend={willConnect ? "Mark as connected and remind me in" : "Remind me to follow up in"}
        />
      )}

      {!editing && willConnect && (
        <p className="hint">Logging this marks {personFirstName || "them"} as connected.</p>
      )}

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className={`btn btn-primary ${onCancel ? "" : "w-full"}`}>
          {saving ? "Saving…" : (submitLabel ?? (editing ? "Save changes" : "Add to timeline"))}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn btn-ghost">
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
