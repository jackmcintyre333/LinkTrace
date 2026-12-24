import { useState, type FormEvent } from "react";
import { api } from "../api/client";
import { DEFAULT_FOLLOWUP, followupIso, localDay, type FollowupValue } from "../lib/followup";
import { daysFromToday, formatDate, formatDay, relativeDay } from "../lib/utils";
import type { Connection } from "../types";
import { ConfirmModal } from "./ConfirmModal";
import { FollowupPicker } from "./FollowupPicker";
import { Alert } from "./ui";

interface FollowUpCardProps {
  connection: Connection;
  onUpdated: (updated: Connection) => void;
}

/** When to follow up next, with controls to reschedule or remove it. */
export function FollowUpCard({ connection, onUpdated }: FollowUpCardProps) {
  const next = connection.next_followup_at;
  const days = next ? daysFromToday(next) : null;
  const dateMissing = connection.missing_fields.includes("connected_on");
  const [editing, setEditing] = useState(false);
  const [followup, setFollowup] = useState<FollowupValue>(DEFAULT_FOLLOWUP);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const save = async (next_followup_at: string | null) => {
    setSaving(true);
    setError(null);
    try {
      onUpdated(await api.updateConnection(connection.id, { next_followup_at }));
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const startEditing = () => {
    // Start from the current date when it's still ahead; otherwise the default.
    setFollowup(next && days! > 0 ? { choice: "custom", customDate: localDay(new Date(next)) } : DEFAULT_FOLLOWUP);
    setError(null);
    setEditing(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const when = followupIso(followup);
    if (when === undefined) {
      setError("Pick a follow-up date.");
      return;
    }
    void save(when);
  };

  const remove = async () => {
    await save(null);
    setConfirmingRemove(false);
  };

  return (
    <section className="card overflow-hidden" aria-labelledby="followup-heading">
      <div className={`px-5 pt-5 pb-4 ${days !== null && days <= 0 ? "bg-due-soft" : ""}`}>
        <h2 id="followup-heading" className="eyebrow">
          Next follow-up
        </h2>
        {editing ? (
          <form onSubmit={handleSubmit} className="mt-3 space-y-4">
            <FollowupPicker value={followup} onChange={setFollowup} />
            {error && <Alert>{error}</Alert>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className="btn btn-primary btn-sm">
                {saving ? "Saving…" : "Save"}
              </button>
              <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost btn-sm">
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            {next ? (
              <>
                <p className={`mt-1.5 font-display text-2xl font-medium ${days! <= 0 ? "text-due" : ""}`}>
                  {days === 0 ? "Today" : days! < 0 ? `Due ${relativeDay(next)}` : relativeDay(next)}
                </p>
                <p className="text-sm text-ink-3">{formatDate(next)}</p>
              </>
            ) : (
              <p className="mt-1.5 text-sm text-ink-2">None scheduled.</p>
            )}
            {error && (
              <div className="mt-3">
                <Alert>{error}</Alert>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={startEditing} className="btn btn-secondary btn-sm">
                {next ? "Edit" : "Set follow-up"}
              </button>
              {next && (
                <button type="button" onClick={() => setConfirmingRemove(true)} disabled={saving} className="btn btn-ghost btn-sm">
                  Remove
                </button>
              )}
            </div>
            {confirmingRemove && (
              <ConfirmModal
                title="Remove this follow-up?"
                confirmLabel="Remove"
                busyLabel="Removing…"
                busy={saving}
                onConfirm={() => void remove()}
                onCancel={() => setConfirmingRemove(false)}
              >
                You won't get a reminder for {connection.first_name || "this person"}.
              </ConfirmModal>
            )}
          </>
        )}
      </div>
      <dl className="divide-y divide-line border-t border-line text-sm">
        <div className="flex justify-between gap-4 px-5 py-3">
          <dt className="text-ink-3">Connected</dt>
          <dd className="text-right font-medium">
            {dateMissing ? <span className="marked">Missing</span> : formatDay(connection.connected_on)}
          </dd>
        </div>
        <div className="flex justify-between gap-4 px-5 py-3">
          <dt className="text-ink-3">Last contact</dt>
          <dd className="text-right font-medium" title={formatDate(connection.last_contacted_at)}>
            {connection.last_contacted_at ? relativeDay(connection.last_contacted_at) : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
