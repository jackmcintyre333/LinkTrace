import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { ForgotPasswordPage } from "./ForgotPasswordPage";

vi.mock("../api/client", () => ({ api: { forgotPassword: vi.fn() } }));

function renderPage() {
  render(
    <MemoryRouter>
      <ForgotPasswordPage />
    </MemoryRouter>,
  );
}

async function submit() {
  await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
}

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    vi.mocked(api.forgotPassword).mockReset();
  });

  it("sends the email and shows the server's reply", async () => {
    vi.mocked(api.forgotPassword).mockResolvedValue({ detail: "If an account exists, we sent a link." });
    renderPage();
    await submit();
    expect(api.forgotPassword).toHaveBeenCalledWith("ada@example.com");
    expect(await screen.findByText("If an account exists, we sent a link.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("shows the server's error, e.g. rate limited", async () => {
    vi.mocked(api.forgotPassword).mockRejectedValue(new Error("Too many attempts. Try again later."));
    renderPage();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts. Try again later.");
  });

  it("shows a generic error for non-Error failures", async () => {
    vi.mocked(api.forgotPassword).mockRejectedValue("boom");
    renderPage();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
  });
});
