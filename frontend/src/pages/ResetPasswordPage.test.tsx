import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { makeUser } from "../test/fixtures";
import type { User } from "../types";
import { ResetPasswordPage } from "./ResetPasswordPage";

vi.mock("../api/client", () => ({ api: { resetPassword: vi.fn() } }));
const logout = vi.fn();
let auth: { user: User | null; logout: () => void } = { user: null, logout };
vi.mock("../context/AuthContext", () => ({ useAuth: () => auth }));

function LoginProbe() {
  const state = useLocation().state as { passwordReset?: boolean } | null;
  return <p>Login page {state?.passwordReset ? "after reset" : ""}</p>;
}

function renderPage(path = "/reset-password?token=abc") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submit(password: string) {
  await userEvent.type(screen.getByLabelText("New password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Set new password" }));
}

describe("ResetPasswordPage", () => {
  beforeEach(() => {
    vi.mocked(api.resetPassword).mockReset();
    logout.mockReset();
    auth = { user: null, logout };
  });

  it("sets the password and sends the user to sign in", async () => {
    vi.mocked(api.resetPassword).mockResolvedValue(undefined);
    renderPage();
    await submit("Brandnew456?");
    expect(api.resetPassword).toHaveBeenCalledWith("abc", "Brandnew456?");
    expect(await screen.findByText("Login page after reset")).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
  });

  it("signs this browser out too when it was signed in", async () => {
    auth.user = makeUser();
    vi.mocked(api.resetPassword).mockResolvedValue(undefined);
    renderPage();
    await submit("Brandnew456?");
    expect(await screen.findByText("Login page after reset")).toBeInTheDocument();
    expect(logout).toHaveBeenCalled();
  });

  it("checks the rules before sending", async () => {
    renderPage();
    await submit("weak");
    expect(api.resetPassword).not.toHaveBeenCalled();
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
  });

  it("shows the server's error for a bad link", async () => {
    vi.mocked(api.resetPassword).mockRejectedValue(new Error("This reset link is invalid or has expired."));
    renderPage();
    await submit("Brandnew456?");
    expect(await screen.findByRole("alert")).toHaveTextContent("This reset link is invalid or has expired.");
    expect(screen.getByRole("button", { name: "Set new password" })).toBeEnabled();
  });

  it("shows a generic error for non-Error failures", async () => {
    vi.mocked(api.resetPassword).mockRejectedValue("boom");
    renderPage();
    await submit("Brandnew456?");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
  });

  it("explains a link without a token", () => {
    renderPage("/reset-password");
    expect(screen.getByRole("alert")).toHaveTextContent("This reset link is incomplete");
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
  });
});
