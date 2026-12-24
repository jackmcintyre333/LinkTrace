import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { redirectTo } from "../lib/redirect";

const GSI_SRC = "https://accounts.google.com/gsi/client";

interface GoogleId {
  initialize(config: { client_id: string; callback: (r: { credential: string }) => void }): void;
  renderButton(el: HTMLElement, options: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let configPromise: Promise<string | null> | null = null;
/** The client ID comes from the API, so one build works in every environment. */
function googleClientId(): Promise<string | null> {
  configPromise ??= api
    .authConfig()
    .then((c) => c.google_client_id)
    .catch(() => {
      configPromise = null;
      return null;
    });
  return configPromise;
}

let scriptPromise: Promise<void> | null = null;
function loadGsi(): Promise<void> {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GSI_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Could not load Google sign-in"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/**
 * "Continue with Google". Renders nothing when the server has Google sign-in
 * off. A new account goes on to Stripe checkout, as email sign-up does.
 */
export function GoogleSignInButton({ onError }: { onError: (message: string | null) => void }) {
  const { loginWithGoogle, billingEnabled } = useAuth();
  const ref = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);

  // Read through a ref so Google's callback always sees the latest values.
  const latest = useRef({ loginWithGoogle, billingEnabled, onError });
  latest.current = { loginWithGoogle, billingEnabled, onError };

  useEffect(() => {
    let cancelled = false;
    void googleClientId().then((id) => !cancelled && setClientId(id));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    loadGsi()
      .then(() => {
        const gid = window.google?.accounts.id;
        if (cancelled || !gid || !ref.current) return;
        gid.initialize({
          client_id: clientId,
          callback: async ({ credential }) => {
            const { loginWithGoogle, billingEnabled, onError } = latest.current;
            onError(null);
            try {
              const { created } = await loginWithGoogle(credential);
              if (created && billingEnabled) {
                const { url } = await api.startCheckout();
                redirectTo(url);
              }
            } catch (err) {
              onError(err instanceof Error ? err.message : "Google sign-in failed");
            }
          },
        });
        gid.renderButton(ref.current, {
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "pill",
          width: ref.current.offsetWidth || 320,
        });
      })
      .catch((err: Error) => !cancelled && latest.current.onError(err.message));
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  if (!clientId) return null;

  return (
    <div className="mt-8">
      <div ref={ref} className="flex h-10 w-full justify-center" />
      <div className="mt-6 flex items-center gap-3 text-xs text-ink-3">
        <span className="h-px flex-1 bg-line" />
        or use email
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
