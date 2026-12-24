import { useState } from "react";
import { api } from "../api/client";
import { isLive } from "../lib/pricing";
import { redirectTo } from "../lib/redirect";
import type { User } from "../types";

const DAY_MS = 24 * 60 * 60 * 1000;

function trialMessage(trialEndsAt: string | null): string {
  if (!trialEndsAt) return "Free trial.";
  const days = Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / DAY_MS);
  return days <= 1 ? "Free trial: last day." : `Free trial: ${days} days left.`;
}

/** One line above every page about the subscription: trial days, a failed card, or an ended plan. */
export function BillingBanner({ user }: { user: User }) {
  const [busy, setBusy] = useState(false);
  const status = user.subscription_status;
  if (status === null || status === "active") return null;

  const go = async (open: () => Promise<{ url: string }>) => {
    setBusy(true);
    try {
      redirectTo((await open()).url);
    } catch {
      setBusy(false);
    }
  };

  let text: string;
  let action: { label: string; open: () => Promise<{ url: string }> };
  let tone = "bg-accent-soft text-accent";
  if (status === "trialing") {
    text = trialMessage(user.trial_ends_at);
    action = { label: "Manage billing", open: api.openPortal };
  } else if (status === "past_due") {
    text = "Your last payment didn't go through.";
    action = { label: "Update card", open: api.openPortal };
    tone = "bg-due-soft text-due";
  } else if (!isLive(user)) {
    text = "Your subscription has ended. Your people are safe and read-only.";
    action = { label: "Resubscribe", open: api.startCheckout };
    tone = "bg-mark-soft text-mark-ink";
  } else {
    return null;
  }

  return (
    <div
      role="status"
      className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm ${tone}`}
    >
      <span className="font-medium">{text}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void go(action.open)}
        className="font-medium underline underline-offset-2"
      >
        {action.label}
      </button>
    </div>
  );
}
