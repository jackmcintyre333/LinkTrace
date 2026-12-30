import { useEffect, useState } from "react";
import { api } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import { CouponField } from "../components/CouponField";
import { Alert } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { clearStashedCoupon, COUPON_STASHED, readStashedCoupon } from "../lib/coupon";
import { FOUNDING_PRICE, STANDARD_PRICE, TRIAL_DAYS } from "../lib/pricing";
import { redirectTo } from "../lib/redirect";

/**
 * Shown to a signed-in account without a live subscription: a new account that
 * left Stripe Checkout early, or a returning one (whose trial is used, so it
 * is told it pays today).
 */
export function StartTrialPage() {
  const { billingConfig, user, logout } = useAuth();
  const returning = user?.trial_ends_at != null;
  const [coupon, setCoupon] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A coupon refused at sign-up comes back here with the reason. Sign-up shows
  // this page as soon as the account exists, so the refusal often lands after.
  useEffect(() => {
    const take = () => {
      const stashed = readStashedCoupon();
      if (!stashed) return;
      clearStashedCoupon();
      setCoupon(stashed.code);
      setError(stashed.error);
    };
    take();
    window.addEventListener(COUPON_STASHED, take);
    return () => window.removeEventListener(COUPON_STASHED, take);
  }, []);
  const founding = billingConfig?.founding_available ?? false;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api.startCheckout(coupon.trim() || undefined);
      redirectTo(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open checkout. Please try again.");
      setBusy(false);
    }
  };

  const price = founding ? FOUNDING_PRICE : STANDARD_PRICE;
  if (returning) {
    return (
      <AuthShell>
        <h1 className="font-display text-3xl font-medium">Welcome back</h1>
        <p className="mt-3 text-ink-2">
          Resubscribe for <span className="font-medium text-ink">${price}/mo</span>, billed today. Your people are right
          where you left them, and you can cancel anytime in two clicks.
        </p>
        <div className="mt-6">
          <CouponField value={coupon} onChange={setCoupon} />
        </div>
        {error && (
          <div className="mt-6">
            <Alert>{error}</Alert>
          </div>
        )}
        <button type="button" onClick={start} disabled={busy} className="btn btn-primary mt-8 w-full">
          {busy ? "Opening checkout…" : "Resubscribe"}
        </button>
        <button type="button" onClick={logout} className="btn btn-ghost mt-3 w-full">
          Sign out
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-medium">Start your {TRIAL_DAYS}-day free trial</h1>
      {founding ? (
        <p className="mt-3 text-ink-2">
          Then <span className="font-medium text-ink">${FOUNDING_PRICE}/mo founding price</span>, locked in for as
          long as you stay (normally ${STANDARD_PRICE}).
        </p>
      ) : (
        <p className="mt-3 text-ink-2">Then ${STANDARD_PRICE}/mo.</p>
      )}
      <p className="mt-3 text-sm text-ink-3">
        You'll add a card on the next step. You won't be charged until the trial ends, and you can cancel anytime
        in two clicks.
      </p>
      <div className="mt-6">
        <CouponField value={coupon} onChange={setCoupon} />
      </div>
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
