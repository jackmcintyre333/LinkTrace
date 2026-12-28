import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, setToken } from "../api/client";
import { PasswordCard } from "./PasswordCard";

vi.mock("../api/client", () => ({ api: { changePassword: vi.fn() }, setToken: vi.fn() }));

async function submit(current: string, next: string) {
  await userEvent.type(screen.getByLabelText("Current password"), current);
  await userEvent.type(screen.getByLabelText("New password"), next);
  await userEvent.click(screen.getByRole("button", { name: "Change password" }));
}

describe("PasswordCard", () => {
  beforeEach(() => {
    vi.mocked(api.changePassword).mockReset();
    vi.mocked(setToken).mockReset();
  });

  it("changes the password and keeps this tab signed in", async () => {
    vi.mocked(api.changePassword).mockResolvedValue({ access_token: "new-token", token_type: "bearer" });
    render(<PasswordCard hasPassword />);
    await submit("Securepass123!", "Brandnew456?");
    expect(api.changePassword).toHaveBeenCalledWith("Securepass123!", "Brandnew456?");
    expect(await screen.findByRole("status")).toHaveTextContent("Password changed");
    expect(setToken).toHaveBeenCalledWith("new-token");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
  });

  it("checks the rules before sending", async () => {
    render(<PasswordCard hasPassword />);
    await submit("Securepass123!", "weak");
    expect(api.changePassword).not.toHaveBeenCalled();
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
  });

  it("shows the server's error", async () => {
    vi.mocked(api.changePassword).mockRejectedValue(new Error("Current password is incorrect"));
    render(<PasswordCard hasPassword />);
    await submit("Wrong1!xx", "Brandnew456?");
    expect(await screen.findByRole("alert")).toHaveTextContent("Current password is incorrect");
    expect(setToken).not.toHaveBeenCalled();
  });

  it("shows a generic error for non-Error failures", async () => {
    vi.mocked(api.changePassword).mockRejectedValue("boom");
    render(<PasswordCard hasPassword />);
    await submit("Securepass123!", "Brandnew456?");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
  });

  it("explains there is nothing to change for Google-only accounts", () => {
    render(<PasswordCard hasPassword={false} />);
    expect(screen.getByText(/You sign in with Google/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).toBeNull();
  });
});
