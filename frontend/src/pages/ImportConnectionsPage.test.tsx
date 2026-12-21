import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { ImportPreview, ImportPreviewRow } from "../types";
import { ImportConnectionsPage } from "./ImportConnectionsPage";

vi.mock("../api/client", () => ({ api: { previewImport: vi.fn(), remapImport: vi.fn(), commitImport: vi.fn() } }));
const previewImport = vi.mocked(api.previewImport);
const commitImport = vi.mocked(api.commitImport);

function row(overrides: Partial<ImportPreviewRow>): ImportPreviewRow {
  return {
    row_number: 2,
    first_name: "Ada",
    last_name: null,
    email: null,
    phone_number: null,
    linkedin_url: null,
    company: null,
    job_title: null,
    status: "connected",
    source: null,
    notes_summary: null,
    connected_at: "2026-05-01",
    issues: [],
    duplicate_of: null,
    ...overrides,
  };
}

const conflictMessage = "Has a connected date but status says Pending — set the status to Connected or clear the date.";

const preview: ImportPreview = {
  headers: ["Name"],
  cells: [["Ada"], ["Bo"], ["Cy"]],
  row_numbers: [2, 3, 4],
  mapping: ["name"],
  rows: [
    row({}),
    row({ row_number: 3, first_name: "Bo", status: "unknown", connected_at: null }),
    row({
      row_number: 4,
      first_name: "Cy",
      status: "pending",
      issues: [{ level: "error", field: "status", message: conflictMessage }],
    }),
  ],
};

async function upload() {
  const { container } = render(
    <MemoryRouter>
      <ImportConnectionsPage />
    </MemoryRouter>,
  );
  await userEvent.upload(
    container.querySelector<HTMLInputElement>('input[type="file"]')!,
    new File(["Name\nAda"], "people.csv", { type: "text/csv" }),
  );
  await screen.findByRole("heading", { name: "Review your rows" });
}

describe("ImportConnectionsPage", () => {
  beforeEach(() => {
    previewImport.mockReset().mockResolvedValue(preview);
    commitImport.mockReset().mockResolvedValue({ created: 1, duplicates: 0, failed: 0, results: [] });
  });

  it("sends the batch interaction type and reminder, plus row overrides", async () => {
    await upload();
    expect(screen.getByRole("radio", { name: "LinkedIn" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "6 months" })).toBeChecked();

    await userEvent.click(screen.getByRole("radio", { name: "Email" }));
    await userEvent.click(screen.getByRole("radio", { name: "3 months" }));
    // Only connected rows get an interaction type.
    expect(screen.queryByLabelText("Connected via, row 3")).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Connected via, row 2"), "meeting");

    await userEvent.click(screen.getByRole("button", { name: /^Import/ }));
    const [rows, , options] = commitImport.mock.calls[0];
    expect(options).toEqual({ interaction_type: "email", followup_months: 3 });
    expect(rows.map((r) => r.row_number)).toEqual([2, 3]);
    expect(rows[0].interaction_type).toBe("meeting");
  });

  it("sends null for no reminder", async () => {
    await upload();
    await userEvent.click(screen.getByRole("radio", { name: "No reminder" }));
    await userEvent.click(screen.getByRole("button", { name: /^Import/ }));
    expect(commitImport.mock.calls[0][2]).toEqual({ interaction_type: "linkedin", followup_months: null });
  });

  it("shows a date/status conflict until it's fixed", async () => {
    await upload();
    const status = screen.getByLabelText("Status, row 4");
    expect(status).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(conflictMessage)).toBeInTheDocument();
    expect(screen.getByLabelText("Include row 4")).not.toBeChecked();

    await userEvent.selectOptions(status, "connected");
    expect(screen.queryByText(conflictMessage)).not.toBeInTheDocument();
    // Fixing the error ticks the row again.
    expect(screen.getByLabelText("Include row 4")).toBeChecked();

    // A new conflict made in the table is flagged too.
    await userEvent.selectOptions(screen.getByLabelText("Status, row 2"), "not_connected");
    const table = screen.getByRole("table");
    expect(
      within(table).getByText(/Has a connected date but status says Not connected/),
    ).toBeInTheDocument();
  });

  it("hides the connected-people options when no connected row is selected", async () => {
    previewImport.mockResolvedValue({
      ...preview,
      rows: [row({ status: "unknown", connected_at: null }), row({ row_number: 3, status: "not_connected", connected_at: null })],
    });
    await upload();
    expect(screen.queryByRole("heading", { name: "For the people you're connected with" })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Status, row 2"), "connected");
    expect(screen.getByRole("heading", { name: "For the people you're connected with" })).toBeInTheDocument();
  });
});
