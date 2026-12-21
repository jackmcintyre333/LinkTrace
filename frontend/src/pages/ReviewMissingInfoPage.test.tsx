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
