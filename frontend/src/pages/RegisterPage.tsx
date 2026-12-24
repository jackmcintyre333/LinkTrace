import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { Alert } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { PASSWORD_RULES, isStrongPassword } from "../lib/passwordRules";
import { redirectTo } from "../lib/redirect";
import { priceAfterTrial } from "../lib/trialCopy";

export function RegisterPage() {
  const { register, billingConfig, billingEnabled } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
        const { url } = await api.startCheckout();
        redirectTo(url);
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
      <p className="mt-2 text-ink-2">14 days free. Cancel anytime in two clicks.</p>

      <GoogleSignInButton onError={setError} />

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
          <ul id="password-hint" className="hint mt-2 space-y-1" aria-live="polite">
            {PASSWORD_RULES.map((rule) => {
              const ok = rule.test(password);
              return (
                <li
                  key={rule.label}
                  className={ok ? "text-accent" : triedSubmit ? "text-danger" : undefined}
                >
                  <span aria-hidden="true">{ok ? "✓" : "•"}</span> {rule.label}
                  <span className="sr-only">{ok ? " (met)" : " (not met)"}</span>
                </li>
              );
            })}
          </ul>
        </div>

        {error && <Alert>{error}</Alert>}

        <button type="submit" disabled={loading} className="btn btn-primary w-full">
          {loading ? "Creating account…" : "Start free trial"}
        </button>
        {billingEnabled && (
          <p className="text-center text-sm text-ink-3">
            Next, you'll add a card. You won't be charged until your 14-day trial ends,{" "}
            {priceAfterTrial(billingConfig)}. Cancel anytime.
          </p>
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
