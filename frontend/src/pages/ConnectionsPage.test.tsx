import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { freezeTime, makeConnection } from "../test/fixtures";
import { ConnectionsPage } from "./ConnectionsPage";

vi.mock("../api/client", () => ({ api: { listConnections: vi.fn(), deleteConnection: vi.fn() } }));

const PEOPLE = [
  makeConnection({
    id: "c1",
    first_name: "Ada",
    last_name: "Lovelace",
    company: "Analytical Engines",
    next_followup_at: "2027-01-10T09:00:00",
    last_contacted_at: "2027-01-01T09:00:00",
  }),
  makeConnection({
    id: "c2",
    first_name: "Grace",
    last_name: "Hopper",
    company: null,
    email: "grace@navy.mil",
    status: "pending",
    missing_fields: ["company"],
    notes_summary: "Compilers",
  }),
  makeConnection({ id: "c3", first_name: "Alan", last_name: "Turing", status: "not_connected", company: "Bletchley" }),
];

function Where() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderPage(path = "/connections") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/connections"
          element={
            <>
              <ConnectionsPage />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");

describe("ConnectionsPage", () => {
  freezeTime();

  beforeEach(() => {
    vi.mocked(api.listConnections).mockReset().mockResolvedValue(PEOPLE);
    vi.mocked(api.deleteConnection).mockReset().mockResolvedValue(undefined);
  });

  it("lists everyone with their details", async () => {
    renderPage();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("3 people in your network.")).toBeInTheDocument();
    expect(rows()).toHaveLength(3);
    expect(screen.getByText("grace@navy.mil")).toBeInTheDocument();
    expect(screen.getByText("Missing company")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ada Lovelace/ })).toHaveAttribute("href", "/connections/c1");
  });

  it("shows an error when loading fails", async () => {
    vi.mocked(api.listConnections).mockRejectedValue(new Error("Server down"));
    renderPage();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });

  it("falls back to a generic load error", async () => {
    vi.mocked(api.listConnections).mockRejectedValue("x");
    renderPage();
    expect(await screen.findByText("Failed to load connections")).toBeInTheDocument();
  });

  it("offers ways to add people when empty", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("No one here yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Add a person/ })).toHaveAttribute("href", "/connections/new");
  });

  it("searches names, companies and notes", async () => {
    renderPage();
    const search = await screen.findByRole("searchbox", { name: /Search people/ });
    await userEvent.type(search, "compilers");
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    await userEvent.type(search, "{Escape}");
    expect(search).toHaveValue("");
    expect(rows()).toHaveLength(3);
  });

  it("filters by status and clears filters when nothing matches", async () => {
    renderPage();
    const group = await screen.findByRole("group", { name: "Filter by status" });
    await userEvent.click(within(group).getByRole("button", { name: /Pending/ }));
    expect(rows()).toHaveLength(1);
    await userEvent.type(screen.getByRole("searchbox"), "nobody");
    expect(screen.getByText("No matches")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(rows()).toHaveLength(3);
    expect(within(group).getByRole("button", { name: /All/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("toggles the needs-info filter in the URL", async () => {
    renderPage();
    const toggle = await screen.findByRole("button", { name: /Needs info/ });
    await userEvent.click(toggle);
    expect(screen.getByTestId("search")).toHaveTextContent("?filter=needs-info");
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Fill in one at a time/ })).toHaveAttribute("href", "/connections/review");
    await userEvent.click(toggle);
    expect(screen.getByTestId("search")).toBeEmptyDOMElement();
  });

  it("opens with the needs-info filter from a link", async () => {
    renderPage("/connections?filter=needs-info");
    expect(await screen.findByText("Grace Hopper")).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
  });

  it("shows the unknown filter only when someone is unknown", async () => {
    vi.mocked(api.listConnections).mockResolvedValue([...PEOPLE, makeConnection({ id: "c4", status: "unknown" })]);
    renderPage();
    const group = await screen.findByRole("group", { name: "Filter by status" });
    expect(within(group).getAllByRole("button")).toHaveLength(5);
  });

  it("jumps to search on /, but not while typing elsewhere", async () => {
    renderPage();
    const search = await screen.findByRole("searchbox");
    fireEvent.keyDown(document.body, { key: "/" });
    expect(search).toHaveFocus();
    search.blur();
    fireEvent.keyDown(search, { key: "/" });
    fireEvent.keyDown(document.body, { key: "a" });
    expect(search).not.toHaveFocus();
  });

  describe("deleting from the table", () => {
    it("asks for confirmation, then removes the person", async () => {
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete Grace Hopper" }));
      const dialog = screen.getByRole("dialog", { name: "Delete this person?" });
      expect(dialog).toHaveTextContent("Grace Hopper and all of their interactions will be removed.");
      expect(api.deleteConnection).not.toHaveBeenCalled();

      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      expect(api.deleteConnection).toHaveBeenCalledWith("c2");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByText("Grace Hopper")).toBeNull();
      expect(rows()).toHaveLength(2);
      expect(screen.getByText("2 people in your network.")).toBeInTheDocument();
    });

    it("keeps the person when cancelled", async () => {
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete Ada Lovelace" }));
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(api.deleteConnection).not.toHaveBeenCalled();
      expect(rows()).toHaveLength(3);
    });

    it("closes on Escape", async () => {
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete Ada Lovelace" }));
      fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("shows the error and keeps the person if the delete fails", async () => {
      vi.mocked(api.deleteConnection).mockRejectedValue(new Error("Not allowed"));
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete Ada Lovelace" }));
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("Not allowed")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(rows()).toHaveLength(3);
    });

    it("uses a generic message for odd failures", async () => {
      vi.mocked(api.deleteConnection).mockRejectedValue("x");
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete Ada Lovelace" }));
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("Delete failed")).toBeInTheDocument();
    });

    it("disables the buttons while deleting", async () => {
      let finish!: () => void;
      vi.mocked(api.deleteConnection).mockReturnValue(new Promise<void>((r) => (finish = r)));
      renderPage();
      await userEvent.click(await screen.findByRole("button", { name: "Delete Ada Lovelace" }));
      await userEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
      // Escape is ignored mid-delete.
      fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      finish();
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });
  });
});
