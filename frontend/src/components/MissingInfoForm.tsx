import { useId, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api/client";
import { DEFAULT_FOLLOWUP, followupIso, type FollowupValue } from "../lib/followup";
import { MISSING_FIELD_LABELS, todayIso } from "../lib/utils";
import type { Connection, ConnectionStatus, ConnectionUpdate } from "../types";
import { FollowupPicker } from "./FollowupPicker";
import { StatusDot } from "./StatusBadge";
import { Alert, Choice } from "./ui";

interface MissingInfoFormProps {
  connection: Connection;
  submitLabel: string;
  onSaved: (updated: Connection) => void;
  /** Extra buttons next to Save, e.g. Skip in the walkthrough. */
  actions?: ReactNode;
}

type ChoosableStatus = Exclude<ConnectionStatus, "unknown">;

/**
 * Inputs for only the fields a connection is missing. Nothing is required:
 * whatever is filled in is saved, and the rest stays flagged.
 */
export function MissingInfoForm({ connection, submitLabel, onSaved, actions }: MissingInfoFormProps) {
  const missing = connection.missing_fields;
  const [status, setStatus] = useState<ChoosableStatus | "">("");
  const [connectedOn, setConnectedOn] = useState("");
  const [notes, setNotes] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [noLinkedin, setNoLinkedin] = useState(false);
  const [company, setCompany] = useState("");
  const [noCompany, setNoCompany] = useState(false);
  const [followup, setFollowup] = useState<FollowupValue>(DEFAULT_FOLLOWUP);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  // Choosing "Connected" here also asks when, if we don't know yet.
  const askDate =
    missing.includes("connected_on") || (status === "connected" && !connection.connected_on);

  // Becoming connected here schedules the follow-up, so ask when.
  const askFollowup = status === "connected" && !connection.next_followup_at;
  const followupAt = askFollowup ? followupIso(followup) : undefined;

  const changes: ConnectionUpdate = {};
  if (status) changes.status = status;
  if (followupAt !== undefined) changes.next_followup_at = followupAt;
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
    if (askFollowup && followupAt === undefined) {
      setError("Pick a follow-up date.");
      return;
    }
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
    <form onSubmit={handleSubmit} className="space-y-5">
      {missing.includes("status") && (
        <Choice
          name={`${id}-status`}
          legend="Where do things stand?"
          value={status}
          onChange={setStatus}
          hint="Pending means you've reached out but haven't heard back."
          options={(
            [
              ["connected", "Connected"],
              ["pending", "Pending"],
              ["not_connected", "Not connected"],
            ] as const
          ).map(([value, label]) => ({
            value,
            label: (
              <>
                <StatusDot status={value} />
                {label}
              </>
            ),
          }))}
        />
      )}

      {askDate && (
        <div>
          <label htmlFor={`${id}-date`} className="label">
            {MISSING_FIELD_LABELS.connected_on}
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={`${id}-date`}
              type="date"
              value={connectedOn}
              max={todayIso()}
              onChange={(e) => setConnectedOn(e.target.value)}
              className="input input-marked mt-0"
            />
            <button type="button" onClick={() => setConnectedOn(todayIso())} className="btn btn-secondary">
              Today
            </button>
          </div>
          <p className="hint">Roughly is fine. It starts the follow-up timer.</p>
        </div>
      )}

      {askFollowup && <FollowupPicker value={followup} onChange={setFollowup} />}

      {missing.includes("notes_summary") && (
        <div>
          <label htmlFor={`${id}-notes`} className="label">
            {MISSING_FIELD_LABELS.notes_summary}
          </label>
          <textarea
            id={`${id}-notes`}
            value={notes}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="How you know them, what you talked about, how they could help."
            className="input input-marked resize-y"
          />
        </div>
      )}

      {missing.includes("linkedin_url") && (
        <NotApplicableField
          id={`${id}-linkedin`}
          label={MISSING_FIELD_LABELS.linkedin_url}
          value={linkedin}
          onChange={setLinkedin}
          notApplicable={noLinkedin}
          onNotApplicable={setNoLinkedin}
          placeholder="linkedin.com/in/…"
          noneLabel="They're not on LinkedIn"
        />
      )}

      {missing.includes("company") && (
        <NotApplicableField
          id={`${id}-company`}
          label={MISSING_FIELD_LABELS.company}
          value={company}
          onChange={setCompany}
          notApplicable={noCompany}
          onNotApplicable={setNoCompany}
          noneLabel="Doesn't apply"
        />
      )}

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap gap-2 pt-1">
        <button type="submit" disabled={saving || !hasChanges} className="btn btn-primary">
          {saving ? "Saving…" : submitLabel}
        </button>
        {actions}
      </div>
    </form>
  );
}

function NotApplicableField({
  id,
  label,
  value,
  onChange,
  notApplicable,
  onNotApplicable,
  placeholder,
  noneLabel,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  notApplicable: boolean;
  onNotApplicable: (value: boolean) => void;
  placeholder?: string;
  noneLabel: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        value={value}
        disabled={notApplicable}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`input ${notApplicable ? "" : "input-marked"}`}
      />
      <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm text-ink-2">
        <input
          type="checkbox"
          checked={notApplicable}
          onChange={(e) => onNotApplicable(e.target.checked)}
          className="checkbox"
        />
        {noneLabel}
      </label>
    </div>
  );
}
