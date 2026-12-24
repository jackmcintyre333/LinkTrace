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
