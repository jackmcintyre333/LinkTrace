import { useState, type FormEvent } from "react";
import type { InteractionCreate, LoggableInteractionType } from "../types";
import { Alert, Choice } from "./ui";

const INTERACTION_TYPES: { value: LoggableInteractionType; label: string }[] = [
  { value: "outreach", label: "Outreach" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "email", label: "Email" },
  { value: "call", label: "Call" },
  { value: "meeting", label: "Meeting" },
  { value: "message", label: "Message" },
  { value: "other", label: "Other" },
];

const OUTREACH_METHODS = [
  "LinkedIn",
  "Email",
  "Phone",
  "In person",
  "Referral",
  "Other",
];

interface InteractionFormProps {
  onSubmit: (data: InteractionCreate) => Promise<void>;
}

const EMPTY: InteractionCreate = {
  interaction_type: "outreach",
  direction: "outbound",
  set_connection_followup: true,
};

export function InteractionForm({ onSubmit }: InteractionFormProps) {
  const [form, setForm] = useState<InteractionCreate>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit(form);
      setForm(EMPTY);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log interaction");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <Choice
        name="interaction-type"
        compact
        legend="What happened?"
        value={form.interaction_type}
        options={INTERACTION_TYPES}
        onChange={(interaction_type) => setForm((prev) => ({ ...prev, interaction_type }))}
      />

      <div>
        <label htmlFor="outreach-method" className="label">
          Via <span className="font-normal text-ink-3">(optional)</span>
        </label>
        <input
          id="outreach-method"
          list="outreach-methods"
          value={form.outreach_method ?? ""}
          onChange={(e) => setForm((prev) => ({ ...prev, outreach_method: e.target.value }))}
          placeholder="LinkedIn, coffee, a mutual friend…"
          className="input"
        />
        <datalist id="outreach-methods">
          {OUTREACH_METHODS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>

      <div>
        <label htmlFor="interaction-notes" className="label">
          Notes
        </label>
        <textarea
          id="interaction-notes"
          value={form.message ?? ""}
          onChange={(e) => setForm((prev) => ({ ...prev, message: e.target.value }))}
          rows={3}
          placeholder="What did you talk about? Anything to follow up on?"
          className="input resize-y"
        />
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-2">
        <input
          type="checkbox"
          checked={form.set_connection_followup ?? true}
          onChange={(e) => setForm((prev) => ({ ...prev, set_connection_followup: e.target.checked }))}
          className="checkbox mt-0.5"
        />
        Mark as connected and remind me again in 6 months
      </label>

      {error && <Alert>{error}</Alert>}

      <button type="submit" disabled={saving} className="btn btn-primary w-full">
        {saving ? "Saving…" : "Add to timeline"}
      </button>
    </form>
  );
}
