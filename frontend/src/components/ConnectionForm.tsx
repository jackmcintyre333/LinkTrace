import { useState, type FormEvent } from "react";
import { todayIso } from "../lib/utils";
import type { ConnectionCreate, ConnectionStatus } from "../types";

interface ConnectionFormProps {
  initial?: ConnectionCreate;
  submitLabel: string;
  onSubmit: (data: ConnectionCreate) => Promise<void>;
  onEnrich?: (linkedinUrl: string) => Promise<Partial<ConnectionCreate>>;
}

const STATUS_OPTIONS: { value: ConnectionStatus; label: string }[] = [
  { value: "not_connected", label: "Not connected" },
  { value: "pending", label: "Pending" },
  { value: "connected", label: "Connected" },
];

export function ConnectionForm({
  initial = {},
  submitLabel,
  onSubmit,
  onEnrich,
}: ConnectionFormProps) {
  const [form, setForm] = useState<ConnectionCreate>({
    status: "not_connected",
    ...initial,
  });
  const [linkedinInput, setLinkedinInput] = useState("");
  const [enriching, setEnriching] = useState(false);
  const [enrichMessage, setEnrichMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof ConnectionCreate, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value || null }));
  };

  const handleEnrich = async () => {
    if (!onEnrich || !linkedinInput.trim()) return;
    setEnriching(true);
    setEnrichMessage(null);
    setError(null);
    try {
      const enriched = await onEnrich(linkedinInput.trim());
      setForm((prev) => ({
        ...prev,
        ...enriched,
        linkedin_url: enriched.linkedin_url ?? linkedinInput.trim(),
      }));
      setEnrichMessage(
        enriched.job_title
          ? "Profile enriched from LinkedIn."
          : "Name inferred from LinkedIn URL. Add more details manually.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrichment failed");
    } finally {
      setEnriching(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {onEnrich && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
          <label className="block text-sm font-medium text-brand-900">
            LinkedIn URL
          </label>
          <p className="mt-1 text-sm text-brand-700">
            Paste a profile URL to auto-fill name and job details.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={linkedinInput}
              onChange={(e) => setLinkedinInput(e.target.value)}
              placeholder="https://www.linkedin.com/in/jane-doe"
              className="flex-1 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
            <button
              type="button"
              onClick={() => void handleEnrich()}
              disabled={enriching || !linkedinInput.trim()}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {enriching ? "Filling…" : "Auto-fill"}
            </button>
          </div>
          {enrichMessage && (
            <p className="mt-2 text-sm text-brand-700">{enrichMessage}</p>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" value={form.first_name ?? ""} onChange={(v) => update("first_name", v)} />
        <Field label="Last name" value={form.last_name ?? ""} onChange={(v) => update("last_name", v)} />
        <Field label="Email" type="email" value={form.email ?? ""} onChange={(v) => update("email", v)} />
        <Field label="Phone" value={form.phone_number ?? ""} onChange={(v) => update("phone_number", v)} />
        <Field label="Job title" value={form.job_title ?? ""} onChange={(v) => update("job_title", v)} />
        <Field label="Company" value={form.company ?? ""} onChange={(v) => update("company", v)} />
        <Field
          label="LinkedIn URL"
          type="url"
          value={form.linkedin_url ?? ""}
          onChange={(v) => update("linkedin_url", v)}
          className="sm:col-span-2"
        />
        <Field label="How you met" value={form.source ?? ""} onChange={(v) => update("source", v)} />
        <div>
          <label className="block text-sm font-medium text-slate-700">Status</label>
          <select
            value={form.status ?? "not_connected"}
            onChange={(e) => {
              const status = e.target.value as ConnectionStatus;
              setForm((prev) => ({
                ...prev,
                status,
                // Most people add someone the day they connect; editable below.
                connected_on:
                  status === "connected" && !prev.connected_on ? todayIso() : prev.connected_on,
              }));
            }}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
            {/* Only imported connections can be unknown, and can't go back to it. */}
            {form.status === "unknown" && (
              <option value="unknown" disabled>
                Unknown — choose one
              </option>
            )}
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {form.status === "connected" && (
            <p className="mt-1 text-xs text-slate-500">
              Setting status to Connected schedules a 6-month follow-up reminder.
            </p>
          )}
        </div>
        {form.status === "connected" && (
          <Field
            label="When you connected"
            type="date"
            value={form.connected_on ?? ""}
            onChange={(v) => update("connected_on", v)}
          />
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">Notes</label>
        <textarea
          value={form.notes_summary ?? ""}
          onChange={(e) => update("notes_summary", e.target.value)}
          rows={4}
          placeholder="Context from your conversation, interests, topics to follow up on…"
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {saving ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-slate-700">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
      />
    </div>
  );
}
