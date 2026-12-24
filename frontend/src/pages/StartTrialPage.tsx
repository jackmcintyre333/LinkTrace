import { useState } from "react";
import { api } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import { Alert } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { FOUNDING_LIMIT, FOUNDING_PRICE, STANDARD_PRICE, TRIAL_DAYS } from "../lib/pricing";
import { redirectTo } from "../lib/redirect";

/** Shown to a signed-in account that hasn't started its trial (e.g. left Stripe Checkout early). */
export function StartTrialPage() {
  const { billingConfig, logout } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spots = billingConfig?.founding_remaining ?? 0;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api.startCheckout();
      redirectTo(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open checkout. Please try again.");
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-medium">Start your {TRIAL_DAYS}-day free trial</h1>
      {spots > 0 ? (
        <p className="mt-3 text-ink-2">
          Then <span className="font-medium text-ink">${FOUNDING_PRICE}/mo founding price</span>, locked in for as
          long as you stay (normally ${STANDARD_PRICE}). {spots.toLocaleString()} of{" "}
          {FOUNDING_LIMIT.toLocaleString()} founding spots left.
        </p>
      ) : (
        <p className="mt-3 text-ink-2">Then ${STANDARD_PRICE}/mo.</p>
      )}
      <p className="mt-3 text-sm text-ink-3">
        You'll add a card on the next step. You won't be charged until the trial ends, and you can cancel anytime
        in two clicks.
      </p>
      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}
      <button type="button" onClick={start} disabled={busy} className="btn btn-primary mt-8 w-full">
        {busy ? "Opening checkout…" : "Start free trial"}
      </button>
      <button type="button" onClick={logout} className="btn btn-ghost mt-3 w-full">
        Sign out
      </button>
    </AuthShell>
  );
}
