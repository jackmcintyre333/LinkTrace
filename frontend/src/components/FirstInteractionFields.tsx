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
 * logged) and the follow-up, counted from the interaction date, or for "No
 * interaction yet" from `connectedDay` (YYYY-MM-DD; today if empty). Returns an
 * error message instead when something still needs picking.
 */
export function firstInteractionChanges(
  value: FirstInteractionValue,
  connectedDay?: string | null,
): ConnectionUpdate | string {
  const { mode, draft, followup } = value;
  if (mode === "log" && !draft.day) return "Pick the date it happened.";
  const next_followup_at = followupIso(followup, followupAnchor(value, connectedDay));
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

/** The day presets count from: the interaction's, or when they connected. */
function followupAnchor(value: FirstInteractionValue, connectedDay?: string | null): string {
  return (value.mode === "log" ? value.draft.day : connectedDay) ?? "";
}

interface FirstInteractionFieldsProps {
  value: FirstInteractionValue;
  onChange: (value: FirstInteractionValue) => void;
  /** Shown for "No interaction yet", above the follow-up: e.g. "When you connected". */
  noInteraction?: ReactNode;
  /** YYYY-MM-DD the follow-up counts from for "No interaction yet". Default today. */
  connectedDay?: string | null;
}

/** Asked whenever someone becomes connected: log how, or just note the date. */
export function FirstInteractionFields({ value, onChange, noInteraction, connectedDay }: FirstInteractionFieldsProps) {
  const id = useId();
  return (
    <div className="space-y-5">
      <div className="space-y-5" data-tour="form-first-interaction">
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
      </div>
      <div data-tour="form-followup">
        <FollowupPicker
          value={value.followup}
          onChange={(followup) => onChange({ ...value, followup })}
          anchor={followupAnchor(value, connectedDay)}
        />
      </div>
    </div>
  );
}
