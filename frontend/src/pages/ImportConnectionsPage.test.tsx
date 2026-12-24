import { fireEvent, render, screen, within } from "@testing-library/react";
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

describe("ImportConnectionsPage, more paths", () => {
  const remapImport = vi.mocked(api.remapImport);

  beforeEach(() => {
    previewImport.mockReset().mockResolvedValue(preview);
    remapImport.mockReset();
    commitImport.mockReset().mockResolvedValue({ created: 1, duplicates: 0, failed: 0, results: [] });
  });

  it.each([
    ["name", "Split into first and last name."],
    ["email", "sorted into the right field"],
    ["phone_number", "sorted into the right field"],
    ["linkedin_url", "Tracking codes are removed"],
    ["status", "Read as Connected"],
    ["connected_at", "The day you connected."],
    ["notes", "Added to the connection's notes as written."],
    ["extra", 'Added to notes as "Name: …"'],
    ["ignore", "This column won't be imported."],
    ["company", "Saved as the connection's company."],
  ] as const)("explains what mapping a column to %s does, and re-reads the sheet", async (field, help) => {
    remapImport.mockResolvedValue({ ...preview, mapping: [field] });
    await upload();
    await userEvent.selectOptions(screen.getByLabelText('Save "Name" as'), field);
    expect(remapImport).toHaveBeenCalledWith(
      { headers: preview.headers, cells: preview.cells, row_numbers: preview.row_numbers },
      [field],
    );
    expect(await screen.findByText(help, { exact: false })).toBeInTheDocument();
  });

  it("notes a column with no values", async () => {
    previewImport.mockResolvedValue({ ...preview, cells: [[""], [""], [""]] });
    await upload();
    expect(screen.getByText("Every cell is empty")).toBeInTheDocument();
  });

  it("shows upload errors, generic or not", async () => {
    previewImport.mockRejectedValueOnce(new Error("Not a spreadsheet"));
    const { container } = render(
      <MemoryRouter>
        <ImportConnectionsPage />
      </MemoryRouter>,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(["x"], "x.csv"));
    expect(await screen.findByText("Not a spreadsheet")).toBeInTheDocument();
    previewImport.mockRejectedValueOnce("x");
    await userEvent.upload(input, new File(["y"], "y.csv"));
    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
  });

  it("accepts a dropped file and highlights the drop zone while dragging", async () => {
    render(
      <MemoryRouter>
        <ImportConnectionsPage />
      </MemoryRouter>,
    );
    const zone = screen.getByText("Drop a spreadsheet here").closest("label")!;
    const file = new File(["Name\nAda"], "people.csv");
    fireEvent.dragOver(zone);
    expect(screen.getByText("Drop it here")).toBeInTheDocument();
    fireEvent.dragLeave(zone);
    expect(screen.getByText("Drop a spreadsheet here")).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(previewImport).toHaveBeenCalledWith(file);
    expect(await screen.findByRole("heading", { name: "Review your rows" })).toBeInTheDocument();
  });

  it("edits cells, ticks rows, and starts over", async () => {
    await upload();
    const all = screen.getByRole("checkbox", { name: "Include all rows" });
    await userEvent.click(all);
    expect(screen.getByText(/of 3 selected/)).toHaveTextContent("3 of 3 selected");
    await userEvent.click(all);
    expect(screen.getByRole("button", { name: "Import 0 people" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Include row 2" }));
    expect(screen.getByRole("button", { name: "Import 1 person" })).toBeEnabled();

    const rowCells = within(screen.getByRole("checkbox", { name: "Include row 2" }).closest("tr")!).getAllByRole("textbox");
    await userEvent.type(rowCells[5], "Acme");
    await userEvent.type(rowCells[rowCells.length - 1], "Met at a fair");
    await userEvent.clear(screen.getByLabelText("Date connected, row 2"));
    await userEvent.selectOptions(screen.getByLabelText("Status, row 2"), "unknown");
    await userEvent.click(screen.getByRole("button", { name: "Import 1 person" }));
    expect(commitImport.mock.calls[0][0][0]).toMatchObject({
      company: "Acme",
      notes_summary: "Met at a fair",
      connected_at: null,
      status: "unknown",
    });
    await screen.findByRole("link", { name: "View people" });
  });

  it("changes the default date for undated rows", async () => {
    await upload();
    const date = screen.getByLabelText("Connected date for rows without one");
    fireEvent.change(date, { target: { value: "2026-03-04" } });
    await userEvent.click(screen.getByRole("button", { name: /^Import/ }));
    expect(commitImport.mock.calls[0][1]).toBe("2026-03-04");
  });

  it("reports what was skipped and lets you import again", async () => {
    commitImport.mockResolvedValue({
      created: 0,
      duplicates: 1,
      failed: 1,
      results: [
        { row_number: 2, outcome: "duplicate", message: "Already in your people" },
        { row_number: 3, outcome: "failed", message: "Needs a name" },
      ],
    } as never);
    await upload();
    await userEvent.click(screen.getByRole("button", { name: /^Import/ }));
    expect(await screen.findByText("duplicates skipped")).toBeInTheDocument();
    expect(screen.getByText(/Already in your people/)).toBeInTheDocument();
    expect(screen.getByText(/Needs a name/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Fill in missing info/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Import another|Start over|again/i }));
    expect(screen.getByText("Drop a spreadsheet here")).toBeInTheDocument();
  });

  it("shows duplicate and warning notes under a row", async () => {
    previewImport.mockResolvedValue({
      ...preview,
      rows: [
        row({ duplicate_of: "Ada Lovelace", issues: [{ level: "warning", field: "email", message: "Odd email" }] }),
      ],
    });
    await upload();
    expect(screen.getByText("Duplicate: Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Odd email")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Include row 2" })).not.toBeChecked();
  });
});
