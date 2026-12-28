import { useState, type FormEvent } from "react";
import { api, setToken } from "../api/client";
import { isStrongPassword } from "../lib/passwordRules";
import { PasswordRules } from "./PasswordRules";
import { Alert } from "./ui";

/** Settings card for changing the password. Google-only accounts get a note instead. */
export function PasswordCard({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!isStrongPassword(next)) {
      setTriedSubmit(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { access_token } = await api.changePassword(current, next);
      // Other sessions were signed out; this token keeps this tab signed in.
      setToken(access_token);
      setCurrent("");
      setNext("");
      setTriedSubmit(false);
      setNotice("Password changed. Other devices have been signed out.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="password-heading">
      <h2 id="password-heading" className="font-display text-lg font-medium">
        Password
      </h2>
      {!hasPassword ? (
        <p className="mt-1.5 text-sm text-ink-2">You sign in with Google, so there's no password to change.</p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-5">
          <div>
            <label htmlFor="current-password" className="label">
              Current password
            </label>
            <input
              id="current-password"
              type="password"
              required
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="new-password" className="label">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              required
              autoComplete="new-password"
              aria-describedby="new-password-hint"
              aria-invalid={triedSubmit && !isStrongPassword(next)}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className="input"
            />
            <PasswordRules id="new-password-hint" password={next} showMissing={triedSubmit} />
          </div>

          {error && <Alert>{error}</Alert>}
          {notice && <Alert tone="success">{notice}</Alert>}

          <button type="submit" disabled={busy} className="btn btn-primary">
            {busy ? "Saving…" : "Change password"}
          </button>
        </form>
      )}
    </section>
  );
}
