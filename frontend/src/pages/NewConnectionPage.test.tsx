import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { makeConnection } from "../test/fixtures";
import { NewConnectionPage } from "./NewConnectionPage";

vi.mock("../api/client", () => ({ api: { enrichLinkedIn: vi.fn(), createConnection: vi.fn() } }));
const tour = { reportForm: vi.fn(), connectionCreated: vi.fn() };
vi.mock("../onboarding/OnboardingContext", () => ({ useOnboarding: () => tour }));

// The form has its own tests; here it only needs to hand data to the page.
let enriched: unknown;
vi.mock("../components/ConnectionForm", () => ({
  ConnectionForm: (props: {
    onSubmit: (d: unknown) => Promise<void>;
    onEnrich: (u: string) => Promise<unknown>;
    onCancel: () => void;
  }) => (
    <div>
      <button onClick={() => void props.onSubmit({ first_name: "Ada" })}>submit</button>
      <button onClick={() => void props.onEnrich("https://linkedin.com/in/ada").then((r) => (enriched = r))}>enrich</button>
      <button onClick={props.onCancel}>cancel</button>
    </div>
  ),
}));

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/connections", "/connections/new"]} initialIndex={1}>
      <Routes>
        <Route path="/connections" element={<p>People list</p>} />
        <Route path="/connections/new" element={<NewConnectionPage />} />
        <Route path="/connections/:id" element={<p>Detail page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("NewConnectionPage", () => {
  beforeEach(() => {
    vi.mocked(api.createConnection).mockReset().mockResolvedValue(makeConnection({ id: "new1" }));
    vi.mocked(api.enrichLinkedIn).mockReset().mockResolvedValue({
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.com",
      phone_number: null,
      linkedin_url: "https://linkedin.com/in/ada",
      job_title: "Mathematician",
      company: "Engines",
      extra: "dropped",
    } as never);
    tour.connectionCreated.mockReset();
  });

  it("creates the person, tells the tour, and opens them", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("Detail page")).toBeInTheDocument();
    expect(api.createConnection).toHaveBeenCalledWith({ first_name: "Ada" });
    expect(tour.connectionCreated).toHaveBeenCalled();
  });

  it("passes only the profile fields from LinkedIn enrichment", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "enrich" }));
    await vi.waitFor(() => expect(enriched).toBeDefined());
    expect(enriched).not.toHaveProperty("extra");
    expect(enriched).toMatchObject({ job_title: "Mathematician", company: "Engines" });
  });

  it("cancel goes back", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "cancel" }));
    expect(await screen.findByText("People list")).toBeInTheDocument();
  });
});
