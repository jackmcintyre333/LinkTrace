import { useId, type ReactNode } from "react";
import { followupIso, whenIso, type FollowupValue } from "../lib/followup";
import type { ConnectionUpdate } from "../types";
import { FollowupPicker } from "./FollowupPicker";
import { InteractionFields, emptyDraft, type InteractionDraft } from "./InteractionForm";
import { Choice } from "./ui";

export type FirstInteractionMode = "log" | "none";

export interface FirstInteractionValue {
  mode: FirstInteractionMode;
  draft: InteractionDraft;
  followup: FollowupValue;
}

const MODE_OPTIONS: { value: FirstInteractionMode; label: string }[] = [
  { value: "log", label: "Log it now" },
  { value: "none", label: "No interaction yet" },
];

export function initialFirstInteraction(
  followup: FollowupValue,
  mode: FirstInteractionMode = "none",
): FirstInteractionValue {
  return { mode, draft: emptyDraft(), followup };
}

/**
 * The request fields for someone becoming connected: the first interaction (if
 * logged) and the follow-up, counted from the interaction date. Returns an
 * error message instead when something still needs picking.
 */
export function firstInteractionChanges(value: FirstInteractionValue): ConnectionUpdate | string {
  const { mode, draft, followup } = value;
  if (mode === "log" && !draft.day) return "Pick the date it happened.";
  const next_followup_at = followupIso(followup, mode === "log" ? draft.day : undefined);
  if (next_followup_at === undefined) return "Pick a follow-up date.";
  if (mode === "none") return { next_followup_at };
  return {
    next_followup_at,
    first_interaction: {
      interaction_type: draft.interaction_type,
      outreach_method: draft.outreach_method.trim() || null,
      message: draft.message.trim() || null,
      interaction_date: whenIso(draft.day),
    },
  };
}

interface FirstInteractionFieldsProps {
  value: FirstInteractionValue;
  onChange: (value: FirstInteractionValue) => void;
  /** Shown for "No interaction yet", above the follow-up: e.g. "When you connected". */
  noInteraction?: ReactNode;
}

/** Asked whenever someone becomes connected: log how, or just note the date. */
export function FirstInteractionFields({ value, onChange, noInteraction }: FirstInteractionFieldsProps) {
  const id = useId();
  return (
    <div className="space-y-5">
      <Choice
        name={`${id}-mode`}
        legend="First interaction"
        value={value.mode}
        options={MODE_OPTIONS}
        onChange={(mode) => onChange({ ...value, mode })}
        hint={value.mode === "log" ? "Its date counts as when you connected." : undefined}
      />
      {value.mode === "log" ? (
        <InteractionFields
          value={value.draft}
          onChange={(draft) => onChange({ ...value, draft })}
          notesLabel="Interaction notes"
        />
      ) : (
        noInteraction
      )}
      <FollowupPicker
        value={value.followup}
        onChange={(followup) => onChange({ ...value, followup })}
        anchor={value.mode === "log" ? value.draft.day : undefined}
      />
    </div>
  );
}
