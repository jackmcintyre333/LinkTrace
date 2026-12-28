import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import { Alert } from "../components/ui";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { detail } = await api.forgotPassword(email);
      setSent(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-medium">Reset your password</h1>
      {sent ? (
        <>
          <Alert tone="success" className="mt-8">
            {sent}
          </Alert>
          <p className="mt-4 text-sm text-ink-2">
            The link expires in 30 minutes. Not there? Check your spam folder.
          </p>
        </>
      ) : (
        <>
          <p className="mt-2 text-ink-2">Enter your email and we'll send you a link to set a new one.</p>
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

            {error && <Alert>{error}</Alert>}

            <button type="submit" disabled={loading} className="btn btn-primary w-full">
              {loading ? "Sending…" : "Send reset link"}
            </button>
          </form>
        </>
      )}

      <p className="mt-8 text-sm text-ink-2">
        Remembered it?{" "}
        <Link to="/login" className="link">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
