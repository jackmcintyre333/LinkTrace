import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import { PasswordRules } from "../components/PasswordRules";
import { Alert } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { isStrongPassword } from "../lib/passwordRules";

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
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
      await api.resetPassword(token ?? "", password);
      // The reset signed out every session, this browser's included.
      if (user) logout();
      navigate("/login", { replace: true, state: { passwordReset: true } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-medium">Set a new password</h1>
      {!token ? (
        <Alert className="mt-8">This reset link is incomplete. Request a new one.</Alert>
      ) : (
        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label htmlFor="password" className="label">
              New password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="new-password"
              autoFocus
              aria-describedby="password-hint"
              aria-invalid={triedSubmit && !isStrongPassword(password)}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
            />
            <PasswordRules id="password-hint" password={password} showMissing={triedSubmit} />
          </div>

          {error && <Alert>{error}</Alert>}

          <button type="submit" disabled={loading} className="btn btn-primary w-full">
            {loading ? "Saving…" : "Set new password"}
          </button>
        </form>
      )}

      <p className="mt-8 text-sm text-ink-2">
        <Link to="/forgot-password" className="link">
          Request a new link
        </Link>
      </p>
    </AuthShell>
  );
}
