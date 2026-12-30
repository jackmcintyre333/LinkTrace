import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import { CouponField } from "../components/CouponField";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { Alert } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { PasswordRules } from "../components/PasswordRules";
import { isStrongPassword } from "../lib/passwordRules";
import { stashCoupon } from "../lib/coupon";
import { redirectTo } from "../lib/redirect";

export function RegisterPage() {
  const { register, billingEnabled } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [coupon, setCoupon] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Show the checklist as a warning only after a submit attempt.
  const [triedSubmit, setTriedSubmit] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) {
      setTriedSubmit(true);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await register(email, password);
      // With billing on, the trial starts on Stripe's page; otherwise the
      // signed-in user is sent to the app by the public-only route.
      if (billingEnabled) {
        const code = coupon.trim();
        try {
          const { url } = await api.startCheckout(code || undefined);
          redirectTo(url);
        } catch (err) {
          // Signed in by now, so this page is about to give way to start-trial.
          if (code) stashCoupon(code, err instanceof Error ? err.message : "That coupon code isn't valid.");
          throw err;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-medium">Start your free trial</h1>
      <p className="mt-2 text-ink-2">
        14 days free{billingEnabled && ", card required"}. Cancel anytime in two clicks.
      </p>

      <GoogleSignInButton onError={setError} coupon={coupon} />

      <form onSubmit={handleSubmit} className="mt-8 space-y-5">
        <div>
          <label htmlFor="email" className="label">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input"
          />
        </div>
        <div>
          <label htmlFor="password" className="label">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="new-password"
            aria-describedby="password-hint"
            aria-invalid={triedSubmit && !isStrongPassword(password)}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input"
          />
          <PasswordRules id="password-hint" password={password} showMissing={triedSubmit} />
        </div>

        {billingEnabled && <CouponField value={coupon} onChange={setCoupon} />}

        {error && <Alert>{error}</Alert>}

        <button type="submit" disabled={loading} className="btn btn-primary w-full">
          {loading ? "Creating account…" : "Start free trial"}
        </button>
        {billingEnabled && (
          <p className="text-center text-sm text-ink-3">Cancel anytime</p>
        )}
      </form>

      <p className="mt-8 text-sm text-ink-2">
        Already have an account?{" "}
        <Link to="/login" className="link">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
