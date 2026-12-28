import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { api } from "./api/client";
import { AuthProvider } from "./context/AuthContext";
import { makeUser } from "./test/fixtures";

vi.mock("driver.js", () => import("./test/fakeDriver"));
vi.mock("./api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api/client")>();
  return {
    ...actual,
    api: {
      me: vi.fn(),
      billingConfig: vi.fn(),
      listConnections: vi.fn(() => Promise.resolve([])),
      upcomingReminders: vi.fn(() => Promise.resolve([])),
      notificationSettings: vi.fn(() => new Promise(() => {})),
      startCheckout: vi.fn(),
      authConfig: vi.fn(() => Promise.resolve({ google_client_id: null })),
    },
  };
});

function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("trial gate", () => {
  beforeEach(() => {
    localStorage.setItem("linktrace_token", "t");
    vi.mocked(api.billingConfig).mockResolvedValue({
      enabled: true,
      founding_limit: 1000,
      founding_remaining: 1000,
      trial_days: 14,
    });
  });

  it("shows StartTrialPage when billing on and no subscription", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: null }));
    renderApp("/connections");
    expect(await screen.findByRole("heading", { name: "Start your 14-day free trial" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
  });

  it("shows Today when trialing", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: "trialing" }));
    renderApp("/");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });

  it("lets a lapsed user into the app (read-only)", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: "canceled" }));
    renderApp("/");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });

  it("does not gate anyone when billing is off", async () => {
    vi.mocked(api.billingConfig).mockResolvedValue({
      enabled: false,
      founding_limit: 1000,
      founding_remaining: 1000,
      trial_days: 14,
    });
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: null }));
    renderApp("/");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });
});

describe("routing", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.billingConfig).mockResolvedValue({
      enabled: true,
      founding_limit: 1000,
      founding_remaining: 1000,
      trial_days: 14,
    });
  });

  const signedOut = () => vi.mocked(api.me).mockRejectedValue(new Error("signed out"));

  it("shows a spinner while working out who is signed in", () => {
    vi.mocked(api.me).mockReturnValue(new Promise(() => {}));
    for (const path of ["/", "/login", "/welcome"]) {
      const { unmount } = renderApp(path);
      expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
      unmount();
    }
  });

  it("shows the landing page at / when signed out", async () => {
    signedOut();
    renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: /Remember the people who matter/ })).toBeInTheDocument();
  });

  it("sends signed-out visitors from app pages to sign in", async () => {
    signedOut();
    renderApp("/connections");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("sends signed-out visitors from checkout pages to sign in", async () => {
    signedOut();
    renderApp("/start-trial");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("shows sign-up to signed-out visitors", async () => {
    signedOut();
    renderApp("/register");
    expect(await screen.findByRole("heading", { name: "Start your free trial" })).toBeInTheDocument();
  });

  it("keeps signed-in users away from sign in", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser());
    renderApp("/login");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });

  it("sends a live subscriber from /start-trial to Today", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: "active" }));
    renderApp("/start-trial");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });

  it("shows the trial page to someone without a subscription", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: null }));
    renderApp("/start-trial");
    expect(await screen.findByRole("heading", { name: "Start your 14-day free trial" })).toBeInTheDocument();
  });

  it("opens the app from /welcome once the subscription is live", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser({ subscription_status: "trialing" }));
    renderApp("/welcome");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });

  it("serves the legal and email-link pages to anyone", async () => {
    signedOut();
    const { unmount } = renderApp("/terms");
    expect(await screen.findByRole("heading", { name: "Terms of Service" })).toBeInTheDocument();
    unmount();
    renderApp("/notifications/unsubscribe");
    expect(await screen.findByText(/This unsubscribe link is invalid/)).toBeInTheDocument();
  });

  it("serves the password pages", async () => {
    signedOut();
    const { unmount } = renderApp("/forgot-password");
    expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
    unmount();
    renderApp("/reset-password?token=t");
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeInTheDocument();
  });

  it("sends unknown paths home", async () => {
    vi.mocked(api.me).mockResolvedValue(makeUser());
    renderApp("/nowhere");
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
  });
});
