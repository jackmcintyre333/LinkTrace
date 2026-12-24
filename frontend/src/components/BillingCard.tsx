import { useState } from "react";
import { api, downloadExport } from "../api/client";
import { FOUNDING_PRICE, STANDARD_PRICE } from "../lib/pricing";
import { redirectTo } from "../lib/redirect";
import type { User } from "../types";
import { Icon } from "./Icon";
import { Alert } from "./ui";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function dateLine(user: User): string | null {
  if (user.subscription_status === "trialing" && user.trial_ends_at) {
    return `Free trial ends ${formatDate(user.trial_ends_at)}`;
  }
  if (!user.current_period_end) return null;
  if (user.cancel_at_period_end) return `Cancels on ${formatDate(user.current_period_end)}`;
  if (user.subscription_status === "active" || user.subscription_status === "past_due") {
    return `Next charge ${formatDate(user.current_period_end)}`;
  }
  return null;
}

/** Settings → Billing: plan, next date, the Stripe portal and the data export. */
export function BillingCard({ user }: { user: User }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = user.is_founding_member
    ? `Founding member · $${FOUNDING_PRICE}/mo, locked in`
    : `LinkTrace · $${STANDARD_PRICE}/mo`;
  const date = dateLine(user);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card overflow-hidden" aria-labelledby="billing-heading">
      <div className="flex items-start gap-4 p-5 sm:p-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken text-ink-2">
          <Icon name="check" className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="billing-heading" className="font-display text-lg font-medium">
            Billing
          </h2>
          <p className="mt-1.5 text-sm font-medium text-ink">{plan}</p>
          {date && <p className="mt-0.5 text-sm text-ink-2">{date}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line bg-sunken/40 px-5 py-4 sm:px-6">
        <button
          type="button"
          disabled={busy}
          className="btn btn-secondary"
          onClick={() => void run(async () => redirectTo((await api.openPortal()).url))}
        >
          Manage billing
        </button>
        <button type="button" disabled={busy} className="btn btn-ghost" onClick={() => void run(downloadExport)}>
          Download my data (CSV)
        </button>
      </div>
      {error && (
        <div className="px-5 pb-4 sm:px-6">
          <Alert>{error}</Alert>
        </div>
      )}
    </section>
  );
}
