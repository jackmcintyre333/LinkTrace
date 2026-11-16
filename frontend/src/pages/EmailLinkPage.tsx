import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";

type Action = "confirm" | "unsubscribe";

const COPY: Record<Action, { working: string; done: string; failed: string }> = {
  confirm: {
    working: "Confirming your reminder emails…",
    done: "You're all set. We'll email you when a follow-up comes due.",
    failed: "This confirmation link is invalid or has expired. Request a new one from Settings.",
  },
  unsubscribe: {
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
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-brand-700">LinkTrace</h1>
        <p
          className={`mt-6 text-sm ${
            state === "failed" ? "text-red-700" : state === "done" ? "text-slate-800" : "text-slate-500"
          }`}
        >
          {COPY[action][state]}
        </p>
        <Link
          to="/settings"
          className="mt-6 inline-block text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          Go to Settings
        </Link>
      </div>
    </div>
  );
}
