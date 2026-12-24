import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import { makeUser } from "../test/fixtures";
import { AuthProvider, useAuth } from "./AuthContext";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: {
      me: vi.fn(),
      billingConfig: vi.fn(),
      login: vi.fn(),
      loginWithGoogle: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    },
  };
});

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

async function renderAuth() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe("AuthProvider", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.me).mockReset().mockResolvedValue(makeUser());
    vi.mocked(api.billingConfig).mockReset().mockResolvedValue({
      enabled: true,
      founding_limit: 1000,
      founding_remaining: 10,
      trial_days: 14,
    });
    vi.mocked(api.login).mockReset().mockResolvedValue({ access_token: "tok" } as never);
    vi.mocked(api.loginWithGoogle).mockReset().mockResolvedValue({ access_token: "gtok", created: true } as never);
    vi.mocked(api.register).mockReset().mockResolvedValue(makeUser());
    vi.mocked(api.logout).mockReset().mockResolvedValue(undefined);
  });

  it("loads the user and billing config", async () => {
    const { result } = await renderAuth();
    expect(result.current.user?.email).toBe("ada@example.com");
    expect(result.current.billingEnabled).toBe(true);
  });

  it("treats unreachable billing as off", async () => {
    vi.mocked(api.billingConfig).mockRejectedValue(new Error("down"));
    const { result } = await renderAuth();
    expect(result.current.billingConfig).toBeNull();
    expect(result.current.billingEnabled).toBe(false);
  });

  it("drops a rejected token", async () => {
    localStorage.setItem("linktrace_token", "stale");
    vi.mocked(api.me).mockRejectedValue(new ApiError(401, "nope"));
    const { result } = await renderAuth();
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem("linktrace_token")).toBeNull();
  });

  it("keeps the token on other errors (e.g. offline)", async () => {
    localStorage.setItem("linktrace_token", "keep");
    vi.mocked(api.me).mockRejectedValue(new Error("offline"));
    const { result } = await renderAuth();
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem("linktrace_token")).toBe("keep");
  });

  it("login stores the token and loads the user", async () => {
    vi.mocked(api.me).mockRejectedValueOnce(new Error("signed out"));
    const { result } = await renderAuth();
    await act(() => result.current.login("ada@example.com", "pw"));
    expect(api.login).toHaveBeenCalledWith("ada@example.com", "pw");
    expect(localStorage.getItem("linktrace_token")).toBe("tok");
    expect(result.current.user).not.toBeNull();
  });

  it("loginWithGoogle reports whether the account is new", async () => {
    const { result } = await renderAuth();
    let outcome: { created: boolean } | undefined;
    await act(async () => {
      outcome = await result.current.loginWithGoogle("cred");
    });
    expect(outcome).toEqual({ created: true });
    expect(localStorage.getItem("linktrace_token")).toBe("gtok");
  });

  it("register creates the account then signs in", async () => {
    const { result } = await renderAuth();
    await act(() => result.current.register("n@example.com", "pw", "Ann", "Lee"));
    expect(api.register).toHaveBeenCalledWith({ email: "n@example.com", password: "pw", first_name: "Ann", last_name: "Lee" });
    expect(api.login).toHaveBeenCalledWith("n@example.com", "pw");
  });

  it("logout clears locally even if the server call fails", async () => {
    vi.mocked(api.logout).mockRejectedValue(new Error("offline"));
    localStorage.setItem("linktrace_token", "tok");
    const { result } = await renderAuth();
    act(() => result.current.logout());
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem("linktrace_token")).toBeNull();
  });

  it("refreshUser returns the fresh user, or null on failure", async () => {
    const { result } = await renderAuth();
    vi.mocked(api.me).mockResolvedValueOnce(makeUser({ first_name: "Grace" }));
    await act(async () => {
      expect((await result.current.refreshUser())?.first_name).toBe("Grace");
    });
    vi.mocked(api.me).mockRejectedValueOnce(new Error("x"));
    await act(async () => {
      expect(await result.current.refreshUser()).toBeNull();
    });
  });

  it("updateUser replaces the user", async () => {
    const { result } = await renderAuth();
    act(() => result.current.updateUser(makeUser({ first_name: "Grace" })));
    expect(result.current.user?.first_name).toBe("Grace");
  });
});

describe("useAuth", () => {
  it("throws outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Bare() {
      useAuth();
      return null;
    }
    expect(() => render(<Bare />)).toThrow("useAuth must be used within AuthProvider");
    expect(screen.queryByText("x")).toBeNull();
  });
});
