import { useId } from "react";
import {
  FOLLOWUP_OPTIONS,
  MAX_FOLLOWUP_DAYS,
  followupDay,
  followupIsPast,
  localDayFromToday,
  type FollowupValue,
} from "../lib/followup";
import { formatDay } from "../lib/utils";
import { Choice } from "./ui";

interface FollowupPickerProps {
  value: FollowupValue;
  onChange: (value: FollowupValue) => void;
  legend?: string;
  /** YYYY-MM-DD the presets count from, e.g. the interaction date. Default today. */
  anchor?: string;
}

/** Presets, a custom date, or no reminder at all. */
export function FollowupPicker({ value, onChange, legend = "Remind me to follow up in", anchor }: FollowupPickerProps) {
  const id = useId();
  const day = followupDay(value, anchor);

  return (
    <div className="space-y-3">
      <Choice
        name={`${id}-followup`}
        compact
        legend={legend}
        value={value.choice}
        options={FOLLOWUP_OPTIONS}
        onChange={(choice) => onChange({ ...value, choice })}
        hint={
          day === null
            ? "No reminder will be sent."
            : followupIsPast(day)
              ? "That date has passed, so this follow-up will be due now."
              : day
                ? `We'll email you on ${formatDay(day)}.`
                : undefined
        }
      />
      {value.choice === "custom" && (
        <div>
          <label htmlFor={`${id}-date`} className="label">
            Follow-up date
          </label>
          <input
            id={`${id}-date`}
            type="date"
            required
            min={localDayFromToday(1)}
            max={localDayFromToday(MAX_FOLLOWUP_DAYS)}
            value={value.customDate}
            onChange={(e) => onChange({ ...value, customDate: e.target.value })}
            className="input"
          />
        </div>
      )}
    </div>
  );
}
