import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { redirectTo } from "../lib/redirect";

const loginWithGoogle = vi.fn();
let billingEnabled = true;

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ loginWithGoogle, billingEnabled }),
}));
vi.mock("../api/client", () => ({ api: { authConfig: vi.fn(), startCheckout: vi.fn() } }));
vi.mock("../lib/redirect", () => ({ redirectTo: vi.fn() }));

// The module caches config and the script between renders, so load it fresh.
async function renderButton(onError = vi.fn()) {
  vi.resetModules();
  const { GoogleSignInButton } = await import("./GoogleSignInButton");
  return { onError, ...render(<GoogleSignInButton onError={onError} />) };
}

let callback: ((r: { credential: string }) => Promise<void>) | undefined;

beforeEach(() => {
  callback = undefined;
  billingEnabled = true;
  loginWithGoogle.mockReset();
  vi.mocked(redirectTo).mockReset();
  vi.mocked(api.startCheckout).mockReset().mockResolvedValue({ url: "https://checkout.stripe.test/s" });
  window.google = {
    accounts: {
      id: {
        initialize: vi.fn((c) => {
          callback = c.callback;
        }),
        renderButton: vi.fn(),
      },
    },
  };
  // Pretend Google's script loads instantly.
  vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
    queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event("load")));
    return node;
  });
});

describe("GoogleSignInButton", () => {
  it("renders nothing when Google sign-in is off", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: null });
    await renderButton();
    await waitFor(() => expect(api.authConfig).toHaveBeenCalled());
    expect(screen.queryByText(/or use email/i)).toBeNull();
  });

  it("sends a new account to checkout", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    loginWithGoogle.mockResolvedValue({ created: true });
    await renderButton();
    await waitFor(() => expect(callback).toBeDefined());
    expect(screen.getByText(/or use email/i)).toBeInTheDocument();
    await callback!({ credential: "tok" });
    expect(loginWithGoogle).toHaveBeenCalledWith("tok");
    expect(redirectTo).toHaveBeenCalledWith("https://checkout.stripe.test/s");
  });

  it("signs in an existing account without checkout", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    loginWithGoogle.mockResolvedValue({ created: false });
    await renderButton();
    await waitFor(() => expect(callback).toBeDefined());
    await callback!({ credential: "tok" });
    expect(api.startCheckout).not.toHaveBeenCalled();
  });

  it("reports a failed sign-in", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    loginWithGoogle.mockRejectedValue(new Error("Google sign-in failed"));
    const { onError } = await renderButton();
    await waitFor(() => expect(callback).toBeDefined());
    await callback!({ credential: "tok" });
    expect(onError).toHaveBeenLastCalledWith("Google sign-in failed");
  });
});
