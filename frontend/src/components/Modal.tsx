import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface ModalProps {
  title: string;
  /** Called when the user dismisses the dialog (Esc). Unmount the Modal to close it. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * A modal form on a dimmed backdrop. Mounted = open. Uses the native <dialog>
 * with showModal(), so the rest of the page is inert and Esc cancels. Focus
 * goes back to whatever opened it when it unmounts.
 */
export function Modal({ title, onClose, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    // Esc fires "cancel": let the parent unmount us instead of the browser closing the dialog.
    const cancel = (e: Event) => {
      e.preventDefault();
      onCloseRef.current();
    };
    dialog.addEventListener("cancel", cancel);
    return () => {
      dialog.removeEventListener("cancel", cancel);
      // Removing an open modal dialog from the DOM takes it out of the top layer;
      // the browser won't restore focus for us in that case.
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // Portalled to <body> so a parent's spacing utilities (e.g. space-y-*) can't
  // override the dialog's auto margins and knock it off-centre.
  return createPortal(
    <dialog ref={ref} aria-labelledby={headingId} className="modal">
      <h2 id={headingId} className="mb-6 font-display text-xl font-medium">
        {title}
      </h2>
      {children}
    </dialog>,
    document.body,
  );
}
