import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { makeConnection } from "../test/fixtures";
import { ReviewMissingInfoPage } from "./ReviewMissingInfoPage";

vi.mock("../api/client", () => ({ api: { listConnections: vi.fn(), updateConnection: vi.fn() } }));

describe("ReviewMissingInfoPage", () => {
  it("advances the counter when skipping, and wraps around", async () => {
    vi.mocked(api.listConnections).mockResolvedValue(
      ["a", "b", "c"].map((id) => makeConnection({ id, first_name: id.toUpperCase(), missing_fields: ["company"] })),
    );
    render(
      <MemoryRouter>
        <ReviewMissingInfoPage />
      </MemoryRouter>,
    );
    const counter = () => screen.getByText("of 3").parentElement;
    expect(await screen.findByText("of 3")).toBeInTheDocument();
    expect(counter()).toHaveTextContent("1 of 3");

    const skip = () => userEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await skip();
    expect(counter()).toHaveTextContent("2 of 3");
    await skip();
    expect(counter()).toHaveTextContent("3 of 3");
    await skip();
    expect(counter()).toHaveTextContent("1 of 3");
  });
});

describe("ReviewMissingInfoPage, other states", () => {
  const renderPage = () =>
    render(
      <MemoryRouter>
        <ReviewMissingInfoPage />
      </MemoryRouter>,
    );

  it("says when nothing is missing", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([makeConnection()]);
    renderPage();
    expect(await screen.findByText("Nothing is missing")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to people" })).toHaveAttribute("href", "/connections");
  });

  it("shows load errors, generic or not", async () => {
    vi.mocked(api.listConnections).mockRejectedValueOnce(new Error("Server down"));
    const { unmount } = renderPage();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
    unmount();
    vi.mocked(api.listConnections).mockRejectedValueOnce("x");
    renderPage();
    expect(await screen.findByText("Failed to load connections")).toBeInTheDocument();
  });

  it("shows what is known, saves, and finishes", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([
      makeConnection({
        email: "ada@example.com",
        company: null,
        job_title: null,
        missing_fields: ["company"],
      }),
    ]);
    vi.mocked(api.updateConnection).mockResolvedValue(makeConnection());
    renderPage();
    expect(await screen.findByText("No role on file")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("Met at a conference")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("target", "_blank");

    await userEvent.type(screen.getByLabelText(/Company/), "Engines Ltd");
    await userEvent.click(screen.getByRole("button", { name: "Save & next" }));
    expect(await screen.findByText("All caught up")).toBeInTheDocument();
    expect(screen.getByText("You filled in 1 profile. Nicely done.")).toBeInTheDocument();
  });
});
