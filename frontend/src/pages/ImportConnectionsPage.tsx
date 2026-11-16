import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type {
  ConnectionStatus,
  ImportField,
  ImportPreview,
  ImportPreviewRow,
  ImportResult,
  ImportRow,
} from "../types";

const FIELD_LABELS: Record<ImportField, string> = {
  name: "Full name",
  first_name: "First name",
  last_name: "Last name",
  email: "Email",
  phone_number: "Phone",
  linkedin_url: "LinkedIn URL",
  company: "Company",
  job_title: "Job title",
  status: "Connection status",
  connected_at: "Date connected",
  notes: "Notes",
  extra: "Notes, labelled with the column name",
  ignore: "Don't import",
};

// What happens to a column's values, shown under its dropdown.
function fieldHelp(field: ImportField, header: string): string {
  switch (field) {
    case "name":
      return "Split into first and last name.";
    case "email":
    case "phone_number":
      return "Emails and phone numbers are sorted into the right field, whichever column they're in.";
    case "linkedin_url":
      return "Tracking codes are removed from the link.";
    case "status":
      return "Read as Connected, Pending (e.g. \"Reached out to\") or Not connected. \"Family\" counts as Connected.";
    case "connected_at":
      return "Counts as your last contact and starts the follow-up timer. Blank dates use the default date below.";
    case "notes":
      return "Added to the connection's notes as written.";
    case "extra":
      return `Added to notes as "${header}: …" so nothing is lost.`;
    case "ignore":
      return "This column won't be imported.";
    default:
      return `Saved as the connection's ${FIELD_LABELS[field].toLowerCase()}.`;
  }
}

type TextField = Exclude<keyof ImportRow, "row_number" | "status" | "connected_at" | "source">;

const TEXT_COLUMNS: { key: TextField; label: string }[] = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "email", label: "Email" },
  { key: "phone_number", label: "Phone" },
  { key: "linkedin_url", label: "LinkedIn" },
  { key: "company", label: "Company" },
  { key: "job_title", label: "Job title" },
];

interface EditableRow extends ImportPreviewRow {
  include: boolean;
}

const inputClass = "w-full min-w-32 rounded border border-slate-200 px-2 py-1 text-sm";

function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function hasError(row: ImportPreviewRow): boolean {
  return row.issues.some((i) => i.level === "error");
}

function toEditable(rows: ImportPreviewRow[]): EditableRow[] {
  // Rows that would fail or duplicate start unticked; the user can fix and tick them.
  return rows.map((r) => ({ ...r, include: !hasError(r) && r.duplicate_of === null }));
}

function toImportRow({ include: _, issues: __, duplicate_of: ___, ...row }: EditableRow): ImportRow {
  return row;
}

export function ImportConnectionsPage() {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [defaultDate, setDefaultDate] = useState(todayIso);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  function showPreview(next: ImportPreview) {
    setPreview(next);
    setRows(toEditable(next.rows));
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    void run(async () => showPreview(await api.previewImport(file)));
  }

  function handleRemap(column: number, field: ImportField) {
    if (!preview) return;
    const mapping = preview.mapping.map((m, i) => (i === column ? field : m));
    const { headers, cells, row_numbers } = preview;
    void run(async () => showPreview(await api.remapImport({ headers, cells, row_numbers }, mapping)));
  }

  function updateRow(index: number, changes: Partial<EditableRow>) {
    setRows((current) => current.map((r, i) => (i === index ? { ...r, ...changes } : r)));
  }

  function handleCommit() {
    const selected = rows.filter((r) => r.include).map(toImportRow);
    void run(async () => setResult(await api.commitImport(selected, defaultDate)));
  }

  function reset() {
    setPreview(null);
    setRows([]);
    setResult(null);
    setError(null);
  }

  const selectedCount = rows.filter((r) => r.include).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Import connections</h1>
        <p className="mt-1 text-slate-500">
          Upload a .csv or .xlsx sheet. We'll guess which column is which; review everything
          before it's saved.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          {error}
        </div>
      )}

      {result ? (
        <ImportResults result={result} onAgain={reset} />
      ) : !preview ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <label className="inline-flex cursor-pointer items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            {busy ? "Reading…" : "Choose a file"}
            <input
              type="file"
              accept=".csv,.xlsx"
              className="sr-only"
              disabled={busy}
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </label>
          <p className="mt-3 text-sm text-slate-500">Up to 5 MB and 1,000 rows. First sheet only.</p>
        </div>
      ) : (
        <>
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="space-y-1">
              <h2 className="font-semibold text-slate-900">Step 1: Check how your columns are read</h2>
              <p className="text-sm text-slate-600">
                Each column in your sheet is matched to a field in LinkTrace. We've guessed the
                matches from your column names and contents. If one is wrong, pick the right field
                from its dropdown.
              </p>
              <p className="text-sm text-amber-700">
                Changing a match re-reads the sheet, so any edits you've made in step 2 are lost.
                Check your columns first.
              </p>
            </div>

            <div className="hidden grid-cols-3 gap-4 border-b border-slate-200 pb-2 text-xs font-medium uppercase tracking-wide text-slate-500 md:grid">
              <span>Column in your sheet</span>
              <span>Example from your sheet</span>
              <span>Save it as</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {preview.headers.map((header, i) => {
                const field = preview.mapping[i];
                const example = preview.cells.find((c) => c[i])?.[i];
                return (
                  <li
                    key={i}
                    className={`grid gap-2 py-3 md:grid-cols-3 md:gap-4 ${field === "ignore" ? "opacity-60" : ""}`}
                  >
                    <div>
                      <p className="text-xs text-slate-500 md:hidden">Column in your sheet</p>
                      <p className="break-words font-medium text-slate-900">{header}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500 md:hidden">Example from your sheet</p>
                      {example ? (
                        <p className="truncate text-sm text-slate-600" title={example}>
                          "{example}"
                        </p>
                      ) : (
                        <p className="text-sm italic text-slate-400">Every cell is empty</p>
                      )}
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 md:hidden" htmlFor={`map-${i}`}>
                        Save it as
                      </label>
                      <select
                        id={`map-${i}`}
                        aria-label={`Save "${header}" as`}
                        value={field}
                        disabled={busy}
                        onChange={(e) => handleRemap(i, e.target.value as ImportField)}
                        className="w-full rounded border border-slate-200 px-2 py-1 text-sm"
                      >
                        {Object.entries(FIELD_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs text-slate-500">{fieldHelp(field, header)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">Step 2: Review your rows</h2>
                <p className="text-sm text-slate-500">
                  Fix anything that looks wrong and untick rows you don't want. Rows with errors
                  or duplicates start unticked.
                </p>
              </div>
              <label className="text-sm text-slate-600">
                Date for rows without one
                <input
                  type="date"
                  value={defaultDate}
                  onChange={(e) => setDefaultDate(e.target.value || todayIso())}
                  className="ml-2 rounded border border-slate-200 px-2 py-1 text-sm"
                />
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-2 py-2 font-medium">
                      <input
                        type="checkbox"
                        aria-label="Include all rows"
                        checked={selectedCount === rows.length}
                        onChange={(e) =>
                          setRows((current) => current.map((r) => ({ ...r, include: e.target.checked })))
                        }
                      />
                    </th>
                    <th className="px-2 py-2 font-medium">Row</th>
                    {TEXT_COLUMNS.map((c) => (
                      <th key={c.key} className="px-2 py-2 font-medium">
                        {c.label}
                      </th>
                    ))}
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium">Date connected</th>
                    <th className="px-2 py-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <PreviewRow
                      key={row.row_number}
                      row={row}
                      defaultDate={defaultDate}
                      onChange={(changes) => updateRow(index, changes)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Start over
            </button>
            <button
              type="button"
              onClick={handleCommit}
              disabled={busy || selectedCount === 0}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy ? "Importing…" : `Import ${selectedCount} connection${selectedCount === 1 ? "" : "s"}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function PreviewRow({
  row,
  defaultDate,
  onChange,
}: {
  row: EditableRow;
  defaultDate: string;
  onChange: (changes: Partial<EditableRow>) => void;
}) {
  const tint = hasError(row) ? "bg-red-50" : row.duplicate_of ? "bg-slate-50 text-slate-400" : "";
  const notes = [
    ...(row.duplicate_of ? [{ level: "duplicate", message: `Duplicate: ${row.duplicate_of}` }] : []),
    ...row.issues,
  ];

  return (
    <>
      <tr className={`border-t border-slate-100 align-top ${tint}`}>
        <td className="px-2 py-2">
          <input
            type="checkbox"
            aria-label={`Include row ${row.row_number}`}
            checked={row.include}
            onChange={(e) => onChange({ include: e.target.checked })}
          />
        </td>
        <td className="px-2 py-2 text-slate-500">{row.row_number}</td>
        {TEXT_COLUMNS.map((c) => (
          <td key={c.key} className="px-2 py-2">
            <input
              value={row[c.key] ?? ""}
              onChange={(e) => onChange({ [c.key]: e.target.value || null })}
              className={inputClass}
            />
          </td>
        ))}
        <td className="px-2 py-2">
          <select
            value={row.status}
            onChange={(e) => onChange({ status: e.target.value as ConnectionStatus })}
            className={inputClass}
          >
            <option value="not_connected">Not connected</option>
            <option value="pending">Pending</option>
            <option value="connected">Connected</option>
          </select>
        </td>
        <td className="px-2 py-2">
          {/* Empty means the default date, which isn't recorded as contact. */}
          <input
            type="date"
            value={row.connected_at ?? ""}
            title={row.connected_at ? undefined : `Uses default date (${defaultDate})`}
            onChange={(e) => onChange({ connected_at: e.target.value || null })}
            className={`${inputClass} ${row.connected_at ? "" : "text-slate-400"}`}
          />
        </td>
        <td className="px-2 py-2">
          <textarea
            value={row.notes_summary ?? ""}
            rows={2}
            onChange={(e) => onChange({ notes_summary: e.target.value || null })}
            className={`${inputClass} min-w-64`}
          />
        </td>
      </tr>
      {notes.length > 0 && (
        <tr className={tint}>
          <td />
          <td colSpan={11} className="px-2 pb-2">
            <ul className="space-y-0.5 text-xs">
              {notes.map((n, i) => (
                <li
                  key={i}
                  className={
                    n.level === "error"
                      ? "text-red-700"
                      : n.level === "warning"
                        ? "text-amber-700"
                        : "text-slate-500"
                  }
                >
                  {n.message}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

function ImportResults({ result, onAgain }: { result: ImportResult; onAgain: () => void }) {
  const skipped = result.results.filter((r) => r.outcome !== "created");

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
      <p className="text-slate-900">
        <span className="font-semibold">{result.created}</span> imported ·{" "}
        <span className="font-semibold">{result.duplicates}</span> skipped as duplicates ·{" "}
        <span className="font-semibold">{result.failed}</span> failed
      </p>
      {skipped.length > 0 && (
        <ul className="space-y-1 text-sm">
          {skipped.map((r) => (
            <li key={r.row_number} className={r.outcome === "failed" ? "text-red-700" : "text-slate-500"}>
              Row {r.row_number}: {r.message}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-3">
        <Link
          to="/connections"
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          View connections
        </Link>
        <button
          type="button"
          onClick={onAgain}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Import another file
        </button>
      </div>
    </div>
  );
}
