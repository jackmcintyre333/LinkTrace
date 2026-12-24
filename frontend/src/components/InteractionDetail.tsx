import { useState } from "react";
import { api } from "../api/client";
import { formatDate } from "../lib/utils";
import type { Interaction } from "../types";
import { ConfirmModal } from "./ConfirmModal";
import { Icon } from "./Icon";
import { InteractionForm } from "./InteractionForm";
import { Modal } from "./Modal";
import { STATUS_LABELS } from "./StatusBadge";
import { INTERACTION_LABELS, isSystemEntry } from "./Timeline";
import { Alert } from "./ui";

interface InteractionDetailProps {
  interaction: Interaction;
  /** Called after an edit is saved. */
  onSaved: () => Promise<void> | void;
  /** Called after the interaction is deleted. */
  onDeleted: () => Promise<void> | void;
}

/** The selected timeline item in full, with Edit and Delete for logged interactions. */
export function InteractionDetail({ interaction: i, onSaved, onDeleted }: InteractionDetailProps) {
  const system = isSystemEntry(i);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const title = system ? (i.status_from ? "Status changed" : "Added to your network") : INTERACTION_LABELS[i.interaction_type];

  const remove = async () => {
    setDeleting(true);
    setError(null);
    try {
      await api.deleteInteraction(i.connection_id, i.id);
      await onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  return (
    <>
      <section className="card p-5 sm:p-6" aria-labelledby="interaction-detail-heading" aria-live="polite">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 id="interaction-detail-heading" className="font-display text-xl font-medium">
              {title}
              {i.outreach_method && <span className="font-sans text-base font-normal text-ink-3"> via {i.outreach_method}</span>}
            </h2>
            <p className="mt-0.5 text-sm text-ink-3">
              <time dateTime={i.interaction_date}>{formatDate(i.interaction_date)}</time>
            </p>
          </div>
          {!system && (
            <div className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => setEditing(true)} className="btn btn-secondary btn-sm">
                <Icon name="edit" className="size-3.5" />
                Edit
              </button>
              <button type="button" onClick={() => setConfirmingDelete(true)} disabled={deleting} className="btn btn-danger btn-sm">
                <Icon name="trash" className="size-3.5" />
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          )}
        </div>

        {i.message ? (
          <p className="mt-4 border-l-2 border-line-strong pl-4 text-[15px] leading-relaxed whitespace-pre-wrap">{i.message}</p>
        ) : (
          !system && <p className="mt-4 text-sm text-ink-3">No notes.</p>
        )}

        {(i.status_to || i.followup_reminder_date) && (
          <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {i.status_to && (
              <div>
                <dt className="text-[13px] text-ink-3">Status</dt>
                <dd className="font-medium">
                  {i.status_from ? (
                    <>
                      {STATUS_LABELS[i.status_from]}
                      <span aria-hidden="true" className="mx-1.5">
                        →
                      </span>
                      <span className="sr-only">to </span>
                      {STATUS_LABELS[i.status_to]}
                    </>
                  ) : (
                    `Added as ${STATUS_LABELS[i.status_to]}`
                  )}
                </dd>
              </div>
            )}
            {i.followup_reminder_date && (
              <div>
                <dt className="text-[13px] text-ink-3">Follow-up set for</dt>
                <dd className="font-medium">{formatDate(i.followup_reminder_date)}</dd>
              </div>
            )}
          </dl>
        )}

        {error && (
          <div className="mt-4">
            <Alert>{error}</Alert>
          </div>
        )}
      </section>

      {confirmingDelete && (
        <ConfirmModal
          title="Delete this interaction?"
          busy={deleting}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmingDelete(false)}
        >
          This cannot be undone.
        </ConfirmModal>
      )}

      {editing && (
        <Modal title="Edit interaction" onClose={() => setEditing(false)}>
          <InteractionForm
            initial={i}
            submitLabel="Save changes"
            onCancel={() => setEditing(false)}
            onSubmit={async (data) => {
              await api.updateInteraction(i.connection_id, i.id, {
                interaction_type: data.interaction_type,
                outreach_method: data.outreach_method ?? null,
                message: data.message ?? null,
                ...(data.interaction_date ? { interaction_date: data.interaction_date } : {}),
              });
              setEditing(false);
              await onSaved();
            }}
          />
        </Modal>
      )}
    </>
  );
}
