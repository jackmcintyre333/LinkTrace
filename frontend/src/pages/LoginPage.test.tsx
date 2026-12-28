import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "./LoginPage";

const login = vi.fn();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ login }) }));
vi.mock("../components/GoogleSignInButton", () => ({ GoogleSignInButton: () => null }));

function renderPage(state?: unknown) {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/login", state }]}>
      <LoginPage />
    </MemoryRouter>,
  );
}

async function signIn() {
  await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "pw");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("LoginPage", () => {
  beforeEach(() => {
    login.mockReset();
  });

  it("signs in with email and password", async () => {
    login.mockResolvedValue(undefined);
    renderPage();
    await signIn();
    expect(login).toHaveBeenCalledWith("ada@example.com", "pw");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the server's error", async () => {
    login.mockImplementation(() => Promise.reject(new Error("Incorrect email or password")));
    renderPage();
    await signIn();
    expect(await screen.findByText("Incorrect email or password")).toBeInTheDocument();
  });

  it("shows a generic error for non-Error failures", async () => {
    login.mockImplementation(() => Promise.reject("boom"));
    renderPage();
    await signIn();
    expect(await screen.findByText("Login failed")).toBeInTheDocument();
  });

  it("links to sign-up", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/register");
  });

  it("links to forgot password", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByText(/Password updated/)).toBeNull();
  });

  it("confirms a password reset", () => {
    renderPage({ passwordReset: true });
    expect(screen.getByText("Password updated. Sign in with your new password.")).toBeInTheDocument();
  });
});
