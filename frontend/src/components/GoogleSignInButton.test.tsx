import { act, render, screen, waitFor } from "@testing-library/react";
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

/** Make renderButton inject an iframe the way Google's script does. */
function renderInjectsIframe() {
  let frame: HTMLIFrameElement | undefined;
  vi.mocked(window.google!.accounts.id.renderButton).mockImplementation((el) => {
    frame = document.createElement("iframe");
    el.appendChild(frame);
  });
  return () => frame;
}

const placeholder = () => screen.queryByTestId("google-signin-placeholder");
const container = () => screen.getByTestId("google-signin-container");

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

  it("shows a placeholder and keeps Google's button hidden until it renders", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    await renderButton();
    await waitFor(() => expect(window.google!.accounts.id.renderButton).toHaveBeenCalled());
    expect(placeholder()).toBeInTheDocument();
    expect(container()).toHaveClass("opacity-0");
  });

  it("stays hidden once the iframe appears, and reveals it after it loads", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    const frame = renderInjectsIframe();
    await renderButton();
    await waitFor(() => expect(frame()).toBeDefined());
    expect(container()).toHaveClass("opacity-0");
    expect(placeholder()).toBeInTheDocument();
    act(() => {
      frame()!.dispatchEvent(new Event("load"));
    });
    expect(container()).toHaveClass("opacity-100");
    expect(placeholder()).toBeNull();
  });

  it("reveals an iframe added after renderButton returns", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    let el: HTMLElement | undefined;
    vi.mocked(window.google!.accounts.id.renderButton).mockImplementation((e) => {
      el = e;
    });
    await renderButton();
    await waitFor(() => expect(el).toBeDefined());
    const frame = document.createElement("iframe");
    el!.appendChild(frame);
    await waitFor(() => {
      frame.dispatchEvent(new Event("load"));
      expect(placeholder()).toBeNull();
    });
  });

  it("reveals after a fallback timeout if the iframe never loads", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    const frame = renderInjectsIframe();
    const { REVEAL_FALLBACK_MS } = await import("./GoogleSignInButton");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    await renderButton();
    await waitFor(() => expect(frame()).toBeDefined());
    const call = setTimeoutSpy.mock.calls.find(([, ms]) => ms === REVEAL_FALLBACK_MS);
    expect(call).toBeDefined();
    expect(placeholder()).toBeInTheDocument();
    act(() => (call![0] as () => void)());
    expect(placeholder()).toBeNull();
    expect(container()).toHaveClass("opacity-100");
    setTimeoutSpy.mockRestore();
  });

  it("cleans up its observer and timer on unmount", async () => {
    vi.mocked(api.authConfig).mockResolvedValue({ google_client_id: "cid" });
    const frame = renderInjectsIframe();
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");
    const { unmount } = await renderButton();
    await waitFor(() => expect(frame()).toBeDefined());
    const removeSpy = vi.spyOn(frame()!, "removeEventListener");
    clearSpy.mockClear();
    disconnectSpy.mockClear();
    unmount();
    expect(disconnectSpy).toHaveBeenCalled();
    expect(clearSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith("load", expect.any(Function));
    clearSpy.mockRestore();
    disconnectSpy.mockRestore();
  });
});
