import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { isLive } from "../lib/pricing";

const MAX_TRIES = 15;

/**
 * Stripe Checkout returns here. Its webhook may land a moment after the
 * browser does, so wait for the subscription to show up before opening the app.
 */
export function WelcomePage({ intervalMs = 1000 }: { intervalMs?: number }) {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async (attempt: number) => {
      const user = await refreshUser();
      if (cancelled) return;
      if (user && isLive(user)) {
        navigate("/", { replace: true });
      } else if (attempt >= MAX_TRIES) {
        setGaveUp(true);
      } else {
        timer = setTimeout(() => void check(attempt + 1), intervalMs);
      }
    };
    void check(1);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refreshUser, navigate, intervalMs]);

  return (
    <div className="flex min-h-dvh items-center justify-center px-6">
      <div role="status" className="max-w-sm text-center">
        {gaveUp ? (
          <>
            <p className="font-display text-2xl font-medium">Almost there</p>
            <p className="mt-2 text-ink-2">
              Your payment went through, we're still setting things up. Refresh in a moment.
            </p>
          </>
        ) : (
          <>
            <span className="mx-auto block size-2 animate-ping rounded-full bg-accent" />
            <p className="mt-6 font-display text-2xl font-medium">Setting up your account…</p>
          </>
        )}
      </div>
    </div>
  );
}
