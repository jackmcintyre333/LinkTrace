import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { stashCoupon } from "../lib/coupon";
import { redirectTo } from "../lib/redirect";

const GSI_SRC = "https://accounts.google.com/gsi/client";
/** Reveal anyway if the iframe never fires `load`, so the button can't stay hidden. */
export const REVEAL_FALLBACK_MS = 1500;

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
export function GoogleSignInButton({
  onError,
  coupon = "",
}: {
  onError: (message: string | null) => void;
  coupon?: string;
}) {
  const { loginWithGoogle, billingEnabled } = useAuth();
  const ref = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  // Google's iframe paints at a large, unstyled size before it resizes itself,
  // so it stays invisible (but laid out) until it has loaded.
  const [ready, setReady] = useState(false);

  // Read through a ref so Google's callback always sees the latest values.
  const latest = useRef({ loginWithGoogle, billingEnabled, onError, coupon });
  latest.current = { loginWithGoogle, billingEnabled, onError, coupon };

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
    let observer: MutationObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let iframe: HTMLIFrameElement | null = null;
    const reveal = () => !cancelled && setReady(true);
    const watchFor = (el: HTMLElement) => {
      const check = () => {
        if (iframe) return;
        iframe = el.querySelector("iframe");
        if (!iframe) return;
        observer?.disconnect();
        iframe.addEventListener("load", reveal, { once: true });
        timer = setTimeout(reveal, REVEAL_FALLBACK_MS);
      };
      observer = new MutationObserver(check);
      observer.observe(el, { childList: true, subtree: true });
      check();
    };
    loadGsi()
      .then(() => {
        const gid = window.google?.accounts.id;
        if (cancelled || !gid || !ref.current) return;
        watchFor(ref.current);
        gid.initialize({
          client_id: clientId,
          callback: async ({ credential }) => {
            const { loginWithGoogle, billingEnabled, onError, coupon } = latest.current;
            onError(null);
            try {
              const { created } = await loginWithGoogle(credential);
              if (created && billingEnabled) {
                const code = coupon.trim();
                try {
                  const { url } = await api.startCheckout(code || undefined);
                  redirectTo(url);
                } catch (err) {
                  if (code) stashCoupon(code, err instanceof Error ? err.message : "That coupon code isn't valid.");
                  throw err;
                }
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
      observer?.disconnect();
      clearTimeout(timer);
      iframe?.removeEventListener("load", reveal);
    };
  }, [clientId]);

  if (!clientId) return null;

  return (
    <div className="mt-8">
      {/* Fixed pill-sized slot: no layout jump, and the oversized first paint is clipped. */}
      <div className="relative h-10 w-full overflow-hidden rounded-full">
        {!ready && (
          <div
            data-testid="google-signin-placeholder"
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center gap-2.5 rounded-full border border-line-strong bg-surface text-sm font-medium text-ink-3"
          >
            <span className="size-4 rounded-full bg-sunken motion-safe:animate-pulse" />
            Continue with Google
          </div>
        )}
        <div
          ref={ref}
          data-testid="google-signin-container"
          aria-hidden={!ready}
          className={`flex h-10 w-full justify-center transition-opacity duration-200 ${
            ready ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />
      </div>
      <div className="mt-6 flex items-center gap-3 text-xs text-ink-3">
        <span className="h-px flex-1 bg-line" />
        or use email
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
