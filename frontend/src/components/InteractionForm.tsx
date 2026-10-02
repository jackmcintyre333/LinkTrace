import { useState, type FormEvent } from "react";
import type { InteractionCreate, LoggableInteractionType } from "../types";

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

export function InteractionForm({ onSubmit }: InteractionFormProps) {
  const [form, setForm] = useState<InteractionCreate>({
    interaction_type: "outreach",
    direction: "outbound",
    set_connection_followup: true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit(form);
      setForm({
        interaction_type: "outreach",
        direction: "outbound",
        set_connection_followup: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log interaction");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <h3 className="text-base font-semibold text-slate-900">Log interaction</h3>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-slate-700">Type</label>
          <select
            value={form.interaction_type}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                interaction_type: e.target.value as LoggableInteractionType,
              }))
            }
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          >
            {INTERACTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Outreach method
          </label>
          <input
            list="outreach-methods"
            value={form.outreach_method ?? ""}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, outreach_method: e.target.value }))
            }
            placeholder="e.g. LinkedIn"
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <datalist id="outreach-methods">
            {OUTREACH_METHODS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">Notes</label>
        <textarea
          value={form.message ?? ""}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, message: e.target.value }))
          }
          rows={3}
          placeholder="What did you discuss? Any follow-up items?"
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input
          type="checkbox"
          checked={form.set_connection_followup ?? true}
          onChange={(e) =>
            setForm((prev) => ({
              ...prev,
              set_connection_followup: e.target.checked,
            }))
          }
          className="rounded border-slate-300"
        />
        Mark as connected and schedule 6-month follow-up
      </label>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {saving ? "Saving…" : "Log interaction"}
      </button>
    </form>
  );
}
