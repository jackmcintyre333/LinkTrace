import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser } from "../test/fixtures";
import type { User } from "../types";
import { WelcomePage } from "./WelcomePage";

const refreshUser = vi.fn<() => Promise<User | null>>();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ refreshUser }) }));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/welcome"]}>
      <Routes>
        <Route path="/welcome" element={<WelcomePage intervalMs={5} />} />
        <Route path="/" element={<p>Today page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("WelcomePage", () => {
  beforeEach(() => refreshUser.mockReset());

  it("polls until live", async () => {
    refreshUser
      .mockResolvedValueOnce(makeUser({ subscription_status: null }))
      .mockResolvedValueOnce(makeUser({ subscription_status: null }))
      .mockResolvedValue(makeUser({ subscription_status: "trialing" }));
    renderPage();
    expect(await screen.findByText("Today page")).toBeInTheDocument();
    expect(refreshUser).toHaveBeenCalledTimes(3);
  });

  it("says so if the subscription never shows up", async () => {
    refreshUser.mockResolvedValue(makeUser({ subscription_status: null }));
    renderPage();
    expect(await screen.findByText(/still setting things up/i)).toBeInTheDocument();
    expect(refreshUser).toHaveBeenCalledTimes(15);
  });
});
