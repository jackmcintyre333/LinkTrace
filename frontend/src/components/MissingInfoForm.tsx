import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api/client";
import { MISSING_FIELD_LABELS, todayIso } from "../lib/utils";
import type { Connection, ConnectionStatus, ConnectionUpdate } from "../types";

interface MissingInfoFormProps {
  connection: Connection;
  submitLabel: string;
  onSaved: (updated: Connection) => void;
  /** Extra buttons next to Save, e.g. Skip in the walkthrough. */
  actions?: ReactNode;
}

const inputBase =
  "w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200";
const inputClass = `mt-1 ${inputBase}`;

/**
 * Inputs for only the fields a connection is missing. Nothing is required:
 * whatever is filled in is saved, and the rest stays flagged.
 */
export function MissingInfoForm({ connection, submitLabel, onSaved, actions }: MissingInfoFormProps) {
  const missing = connection.missing_fields;
  const [status, setStatus] = useState<ConnectionStatus | "">("");
  const [connectedOn, setConnectedOn] = useState("");
  const [notes, setNotes] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [noLinkedin, setNoLinkedin] = useState(false);
  const [company, setCompany] = useState("");
  const [noCompany, setNoCompany] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Choosing "Connected" here also asks when, if we don't know yet.
  const askDate =
    missing.includes("connected_on") || (status === "connected" && !connection.connected_on);

  const changes: ConnectionUpdate = {};
  if (status) changes.status = status;
  if (askDate && connectedOn) changes.connected_on = connectedOn;
  if (notes.trim()) changes.notes_summary = notes.trim();
  if (linkedin.trim()) changes.linkedin_url = linkedin.trim();
  else if (noLinkedin) changes.linkedin_not_applicable = true;
  if (company.trim()) changes.company = company.trim();
  else if (noCompany) changes.company_not_applicable = true;
  const hasChanges = Object.keys(changes).length > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.updateConnection(connection.id, changes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {missing.includes("status") && (
        <Field label={MISSING_FIELD_LABELS.status} hint="Your sheet didn't say. Where do things stand?">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as ConnectionStatus | "")}
            className={inputClass}
          >
            <option value="">Choose a status…</option>
            <option value="connected">Connected</option>
            <option value="pending">Pending (reached out, no reply yet)</option>
            <option value="not_connected">Not connected</option>
          </select>
        </Field>
      )}

      {askDate && (
        <Field
          label={MISSING_FIELD_LABELS.connected_on}
          hint="Roughly is fine. It starts the follow-up timer."
        >
          <div className="mt-1 flex gap-2">
            <input
              type="date"
              value={connectedOn}
              max={todayIso()}
              onChange={(e) => setConnectedOn(e.target.value)}
              className={inputBase}
            />
            <button
              type="button"
              onClick={() => setConnectedOn(todayIso())}
              className="shrink-0 rounded-lg border border-slate-200 px-3 text-sm text-slate-700 hover:bg-slate-50"
            >
              Today
            </button>
          </div>
        </Field>
      )}

      {missing.includes("notes_summary") && (
        <Field
          label={MISSING_FIELD_LABELS.notes_summary}
          hint="How you know them, what you talked about, how they could help."
        >
          <textarea
            value={notes}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
          />
        </Field>
      )}

      {missing.includes("linkedin_url") && (
        <NotApplicableField
          label={MISSING_FIELD_LABELS.linkedin_url}
          value={linkedin}
          onChange={setLinkedin}
          notApplicable={noLinkedin}
          onNotApplicable={setNoLinkedin}
          placeholder="https://www.linkedin.com/in/…"
        />
      )}

      {missing.includes("company") && (
        <NotApplicableField
          label={MISSING_FIELD_LABELS.company}
          value={company}
          onChange={setCompany}
          notApplicable={noCompany}
          onNotApplicable={setNoCompany}
        />
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={saving || !hasChanges}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : submitLabel}
        </button>
        {actions}
      </div>
    </form>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700">{label}</label>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      {children}
    </div>
  );
}

function NotApplicableField({
  label,
  value,
  onChange,
  notApplicable,
  onNotApplicable,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  notApplicable: boolean;
  onNotApplicable: (value: boolean) => void;
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      <input
        value={value}
        disabled={notApplicable}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} disabled:border-slate-200 disabled:bg-slate-50`}
      />
      <label className="mt-1 flex items-center gap-2 text-sm text-slate-600">
        <input
          type="checkbox"
          checked={notApplicable}
          onChange={(e) => onNotApplicable(e.target.checked)}
        />
        Doesn't have one or Not Applicable
      </label>
    </Field>
  );
}
