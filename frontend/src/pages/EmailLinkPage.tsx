import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { Wordmark } from "../components/Layout";

type Action = "confirm" | "unsubscribe";

const COPY: Record<Action, { title: string; working: string; done: string; failed: string }> = {
  confirm: {
    title: "Reminder emails",
    working: "Confirming your reminder emails…",
    done: "You're all set. We'll email you when a follow-up comes due.",
    failed: "This confirmation link is invalid or has expired. Request a new one from Settings.",
  },
  unsubscribe: {
    title: "Reminder emails",
    working: "Turning off reminder emails…",
    done: "Reminder emails are off. You can turn them back on any time in Settings.",
    failed: "This unsubscribe link is invalid. You can turn reminder emails off in Settings.",
  },
};

export function EmailLinkPage({ action }: { action: Action }) {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<"working" | "done" | "failed">(token ? "working" : "failed");

  useEffect(() => {
    if (!token) return;
    // Both endpoints are idempotent, so StrictMode's double effect is harmless.
    const call =
      action === "confirm"
        ? api.confirmEmailReminders(token)
        : api.unsubscribeEmailRemindersByLink(token);
    call.then(() => setState("done")).catch(() => setState("failed"));
  }, [action, token]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm animate-rise">
        <Wordmark />
        <div className="mt-10" role="status" aria-live="polite">
          <span
            className={`flex size-11 items-center justify-center rounded-full ${
              state === "done"
                ? "bg-accent-soft text-accent"
                : state === "failed"
                  ? "bg-danger-soft text-danger"
                  : "bg-sunken text-ink-3"
            }`}
          >
            {state === "working" ? (
              <span className="size-2 animate-ping rounded-full bg-current" />
            ) : (
              <Icon name={state === "done" ? "check" : "close"} className="size-5" />
            )}
          </span>
          <h1 className="mt-5 font-display text-2xl font-medium">{COPY[action].title}</h1>
          <p className="mt-2 text-ink-2">{COPY[action][state]}</p>
        </div>
        <Link to="/settings" className="btn btn-secondary mt-8">
          Go to Settings
        </Link>
      </div>
    </div>
  );
}
