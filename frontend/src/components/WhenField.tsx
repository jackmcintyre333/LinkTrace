import { useId, useState } from "react";
import { localDayFromToday } from "../lib/followup";
import { Choice } from "./ui";

type WhenChoice = "today" | "yesterday" | "pick";

const OPTIONS: { value: WhenChoice; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "pick", label: "Pick a date" },
];

interface WhenFieldProps {
  /** Local calendar day, YYYY-MM-DD ("" while a picked date is cleared). */
  value: string;
  onChange: (day: string) => void;
  legend?: string;
}

/** When something happened: Today, Yesterday, or any past date. */
export function WhenField({ value, onChange, legend = "When" }: WhenFieldProps) {
  const id = useId();
  const today = localDayFromToday(0);
  const yesterday = localDayFromToday(-1);
  // Kept apart from the value so "Pick a date" stays open on today's date.
  const [choice, setChoice] = useState<WhenChoice>(
    value === today ? "today" : value === yesterday ? "yesterday" : "pick",
  );

  const choose = (next: WhenChoice) => {
    setChoice(next);
    if (next === "today") onChange(today);
    if (next === "yesterday") onChange(yesterday);
  };

  return (
    <div className="space-y-3">
      <Choice name={`${id}-when`} compact legend={legend} value={choice} options={OPTIONS} onChange={choose} />
      {choice === "pick" && (
        <div>
          <label htmlFor={`${id}-date`} className="label">
            Date
          </label>
          <input
            id={`${id}-date`}
            type="date"
            required
            max={today}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="input"
          />
        </div>
      )}
    </div>
  );
}
