import type { ReactNode } from "react";
import { Modal } from "./Modal";

interface ConfirmModalProps {
  title: string;
  /** The explanation shown above the buttons. */
  children: ReactNode;
  confirmLabel?: string;
  /** Shown on the confirm button while `busy`. */
  busyLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  /** Cancel button and Esc; ignored while `busy`. */
  onCancel: () => void;
}

/** A destructive-action confirmation on a Modal: Cancel + danger button. Mounted = open. */
export function ConfirmModal({
  title,
  children,
  confirmLabel = "Delete",
  busyLabel = "Deleting…",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <Modal title={title} onClose={cancel}>
      <p className="text-ink-2">{children}</p>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={cancel} disabled={busy} className="btn btn-secondary">
          Cancel
        </button>
        <button type="button" onClick={onConfirm} disabled={busy} className="btn btn-danger">
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
