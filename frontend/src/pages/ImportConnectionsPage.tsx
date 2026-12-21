import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { INTERACTION_TYPES } from "../components/InteractionForm";
import { Alert, Choice, PageHeader } from "../components/ui";
import { plural, todayIso } from "../lib/utils";
import type {
  ConnectionStatus,
  ImportField,
  ImportFollowupMonths,
  ImportIssue,
  ImportPreview,
  ImportPreviewRow,
  ImportResult,
  ImportRow,
  LoggableInteractionType,
} from "../types";

const TYPE_LABELS = Object.fromEntries(INTERACTION_TYPES.map((t) => [t.value, t.label])) as Record<
  LoggableInteractionType,
  string
>;

type FollowupMonthsChoice = `${ImportFollowupMonths}` | "none";

const FOLLOWUP_MONTH_OPTIONS: { value: FollowupMonthsChoice; label: string }[] = [
  { value: "1", label: "1 month" },
  { value: "3", label: "3 months" },
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "none", label: "No reminder" },
];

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
  notes: "General personal details",
  extra: "General personal details, labelled with the column name",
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
      return "The day you connected. Each connected person gets an interaction on this date, and the reminder counts from it. Blank dates use the default date below.";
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

type TextField = Exclude<keyof ImportRow, "row_number" | "status" | "connected_at" | "source" | "interaction_type">;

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

const inputBase =
  "w-full min-w-32 rounded-lg border bg-surface px-2.5 py-1.5 text-sm text-ink transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 focus:outline-none";

// Empty cells the app will ask about after import, highlighted in amber.
// Same rules as the API's missing_fields; nothing here blocks importing.
type NudgedField = "status" | "connected_at" | "notes_summary" | "linkedin_url" | "company";

function rowMissing(row: ImportRow): Set<NudgedField> {
  const missing = new Set<NudgedField>();
  if (row.status === "unknown" && !row.connected_at) missing.add("status");
  if (!row.notes_summary?.trim()) missing.add("notes_summary");
  if (!row.linkedin_url?.trim()) missing.add("linkedin_url");
  if (!row.company?.trim()) missing.add("company");
  return missing;
}

function cellClass(missing: boolean): string {
  return `${inputBase} ${missing ? "border-mark bg-mark-soft" : "border-line"}`;
}

/** Same rule as the API: Connected, or a connected date with no status. */
function isConnected(row: ImportRow): boolean {
  return row.status === "connected" || (row.status === "unknown" && !!row.connected_at);
}

function hasStatusConflict(row: ImportRow): boolean {
  return !!row.connected_at && (row.status === "not_connected" || row.status === "pending");
}

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  connected: "Connected",
  pending: "Pending",
  not_connected: "Not connected",
  unknown: "Unknown",
};

/** The preview's issues, with the date/status conflict re-checked as the row is edited. */
function liveIssues(row: ImportPreviewRow): ImportIssue[] {
  const issues = row.issues.filter((i) => !(i.level === "error" && i.field === "status"));
  if (hasStatusConflict(row)) {
    issues.push({
      level: "error",
      field: "status",
      message: `Has a connected date but status says ${STATUS_LABELS[row.status]} — set the status to Connected or clear the date.`,
    });
  }
  return issues;
}

function hasError(row: ImportPreviewRow): boolean {
  return liveIssues(row).some((i) => i.level === "error");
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
  const [batchType, setBatchType] = useState<LoggableInteractionType>("linkedin");
  const [followupMonths, setFollowupMonths] = useState<FollowupMonthsChoice>("6");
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
    setRows((current) =>
      current.map((r, i) => {
        if (i !== index) return r;
        const next = { ...r, ...changes };
        // Fixing the error that unticked a row ticks it again.
        if (!("include" in changes) && hasError(r) && !hasError(next) && next.duplicate_of === null) {
          next.include = true;
        }
        return next;
      }),
    );
  }

  function handleCommit() {
    const selected = rows.filter((r) => r.include).map(toImportRow);
    const options = {
      interaction_type: batchType,
      followup_months: followupMonths === "none" ? null : (Number(followupMonths) as ImportFollowupMonths),
    };
    void run(async () => setResult(await api.commitImport(selected, defaultDate, options)));
  }

  function reset() {
    setPreview(null);
    setRows([]);
    setResult(null);
    setError(null);
  }

  const selectedCount = rows.filter((r) => r.include).length;
  const incompleteCount = rows.filter((r) => r.include && rowMissing(r).size > 0).length;
  const connectedCount = rows.filter((r) => r.include && isConnected(r)).length;

  const step = result ? 3 : preview ? 2 : 1;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Import"
        title="Bring in a spreadsheet"
        description="Upload a .csv or .xlsx. We'll guess which column is which, and nothing is saved until you've checked it."
      />

      <Steps current={step} />

      {error && <Alert>{error}</Alert>}

      {result ? (
        <ImportResults result={result} onAgain={reset} />
      ) : !preview ? (
        <DropZone busy={busy} onFile={handleFile} />
      ) : (
        <>
          <section className="card overflow-hidden" aria-labelledby="columns-heading">
            <div className="space-y-1.5 border-b border-line p-5 sm:p-6">
              <h2 id="columns-heading" className="font-display text-xl font-medium">
                Check how your columns are read
              </h2>
              <p className="text-sm text-pretty text-ink-2">
                We matched each column to a field from its name and contents. If one is wrong, pick
                the right field.
              </p>
              <p className="flex items-start gap-2 text-sm text-mark-ink">
                <Icon name="highlighter" className="mt-0.5 size-3.5" />
                Changing a match re-reads the sheet, so edits to the rows below are lost. Fix
                columns first.
              </p>
            </div>

            <div className="hidden grid-cols-3 gap-6 border-b border-line bg-sunken/50 px-6 py-2.5 text-xs font-medium text-ink-3 md:grid">
              <span>Column in your sheet</span>
              <span>Example</span>
              <span>Save it as</span>
            </div>
            <ul className="divide-y divide-line">
              {preview.headers.map((header, i) => {
                const field = preview.mapping[i];
                const example = preview.cells.find((c) => c[i])?.[i];
                return (
                  <li
                    key={i}
                    className={`grid gap-2 px-5 py-4 transition-opacity md:grid-cols-3 md:gap-6 md:px-6 ${field === "ignore" ? "opacity-55" : ""}`}
                  >
                    <div>
                      <p className="text-xs text-ink-3 md:hidden">Column</p>
                      <p className="font-medium break-words">{header}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-ink-3 md:hidden">Example</p>
                      {example ? (
                        <p className="truncate font-display text-sm text-ink-2 italic" title={example}>
                          “{example}”
                        </p>
                      ) : (
                        <p className="text-sm text-ink-3">Every cell is empty</p>
                      )}
                    </div>
                    <div>
                      <label className="text-xs text-ink-3 md:hidden" htmlFor={`map-${i}`}>
                        Save it as
                      </label>
                      <select
                        id={`map-${i}`}
                        aria-label={`Save "${header}" as`}
                        value={field}
                        disabled={busy}
                        onChange={(e) => handleRemap(i, e.target.value as ImportField)}
                        className="input mt-0 py-2 text-sm"
                      >
                        {Object.entries(FIELD_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <p className="hint text-xs">{fieldHelp(field, header)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {connectedCount > 0 && (
            <section className="card space-y-6 p-5 sm:p-6" aria-labelledby="batch-heading">
              <div className="space-y-1.5">
                <h2 id="batch-heading" className="font-display text-xl font-medium">
                  For the people you're connected with
                </h2>
                <p className="text-sm text-pretty text-ink-2">
                  Each connected person ({connectedCount} selected) gets one interaction on the day you
                  connected, so their timeline starts there. You can change the type for a single row
                  in the table below.
                </p>
              </div>
              <Choice
                name="batch-interaction-type"
                compact
                legend="How did you connect with these people?"
                value={batchType}
                options={INTERACTION_TYPES}
                onChange={setBatchType}
              />
              <Choice
                name="batch-followup"
                compact
                legend="Remind me in"
                value={followupMonths}
                options={FOLLOWUP_MONTH_OPTIONS}
                onChange={setFollowupMonths}
                hint={
                  followupMonths === "none"
                    ? "No reminders will be sent."
                    : "Counted from each person's connected date. If that's already passed, the follow-up is due now."
                }
              />
              <div>
                <label htmlFor="default-date" className="label">
                  Connected date for rows without one
                </label>
                <input
                  id="default-date"
                  type="date"
                  max={todayIso()}
                  value={defaultDate}
                  onChange={(e) => setDefaultDate(e.target.value || todayIso())}
                  className="input max-w-xs"
                />
                <p className="hint">Used as their connected date and the date of their interaction.</p>
              </div>
            </section>
          )}

          <section className="card overflow-hidden" aria-labelledby="rows-heading">
            <div className="flex flex-col gap-4 border-b border-line p-5 sm:p-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="space-y-1.5">
                <h2 id="rows-heading" className="font-display text-xl font-medium">
                  Review your rows
                </h2>
                <p className="text-sm text-pretty text-ink-2">
                  Fix anything that looks off and untick rows you don't want. Errors and duplicates
                  start unticked.
                </p>
                {incompleteCount > 0 && (
                  <p className="text-sm text-pretty text-ink-2">
                    <span className="marked">
                      {incompleteCount} {incompleteCount === 1 ? "row is" : "rows are"} missing info
                    </span>{" "}
                    (highlighted). Fill it in here, or import now and finish later.
                  </p>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-sunken/50 text-xs text-ink-3">
                  <tr>
                    <th className="py-2.5 pr-2 pl-5 font-medium">
                      <input
                        type="checkbox"
                        aria-label="Include all rows"
                        checked={selectedCount === rows.length}
                        onChange={(e) =>
                          setRows((current) => current.map((r) => ({ ...r, include: e.target.checked })))
                        }
                        className="checkbox"
                      />
                    </th>
                    <th className="px-2 py-2.5 font-medium">Row</th>
                    {TEXT_COLUMNS.map((c) => (
                      <th key={c.key} className="px-2 py-2.5 font-medium whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                    <th className="px-2 py-2.5 font-medium">Status</th>
                    <th className="px-2 py-2.5 font-medium whitespace-nowrap">Date connected</th>
                    <th className="px-2 py-2.5 font-medium whitespace-nowrap">Connected via</th>
                    <th className="py-2.5 pr-5 pl-2 font-medium">General personal details</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <PreviewRow
                      key={row.row_number}
                      row={row}
                      defaultDate={defaultDate}
                      batchType={batchType}
                      onChange={(changes) => updateRow(index, changes)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sticky so the main action is reachable from anywhere in a long sheet. */}
          <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 p-3 pl-5 shadow-[0_8px_30px_-12px_rgb(0_0_0/0.25)] backdrop-blur lg:bottom-6">
            <p className="text-sm text-ink-2">
              <span className="font-medium text-ink tabular-nums">{selectedCount}</span> of{" "}
              {rows.length} selected
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={reset} className="btn btn-ghost">
                Start over
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={busy || selectedCount === 0}
                className="btn btn-primary"
              >
                {busy ? "Importing…" : `Import ${plural(selectedCount, "person", "people")}`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const STEPS = ["Upload", "Check", "Done"];

function Steps({ current }: { current: number }) {
  return (
    <ol className="flex items-center gap-2 text-sm">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < current ? "done" : n === current ? "current" : "todo";
        return (
          <li key={label} className="flex items-center gap-2" aria-current={state === "current" ? "step" : undefined}>
            {i > 0 && (
              <span aria-hidden="true" className={`h-px w-6 sm:w-10 ${n <= current ? "bg-accent" : "bg-line-strong"}`} />
            )}
            <span
              className={`flex size-6 items-center justify-center rounded-full text-xs font-medium ${
                state === "todo" ? "border border-line-strong text-ink-3" : "bg-accent text-on-accent"
              }`}
            >
              {state === "done" ? <Icon name="check" className="size-3.5" /> : n}
            </span>
            <span className={state === "todo" ? "text-ink-3" : "font-medium"}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function DropZone({ busy, onFile }: { busy: boolean; onFile: (file: File | undefined) => void }) {
  const [over, setOver] = useState(false);

  return (
    <label
      data-tour="import-upload"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!busy) onFile(e.dataTransfer.files[0]);
      }}
      className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
        over ? "border-accent bg-accent-soft" : "border-line-strong hover:border-ink-3 hover:bg-sunken/50"
      }`}
    >
      <span
        className={`flex size-12 items-center justify-center rounded-full transition-colors ${
          over ? "bg-accent text-on-accent" : "bg-sunken text-ink-2"
        }`}
      >
        <Icon name="sheet" className="size-5" />
      </span>
      <span className="mt-4 font-display text-lg font-medium">
        {busy ? "Reading your sheet…" : over ? "Drop it here" : "Drop a spreadsheet here"}
      </span>
      <span className="mt-1 text-sm text-ink-2">
        or <span className="link">choose a file</span>. CSV or Excel, up to 5 MB and 1,000 rows.
      </span>
      <input
        type="file"
        accept=".csv,.xlsx"
        className="sr-only"
        disabled={busy}
        onChange={(e) => onFile(e.target.files?.[0])}
      />
    </label>
  );
}

function PreviewRow({
  row,
  defaultDate,
  batchType,
  onChange,
}: {
  row: EditableRow;
  defaultDate: string;
  batchType: LoggableInteractionType;
  onChange: (changes: Partial<EditableRow>) => void;
}) {
  const tint = hasError(row) ? "bg-danger-soft/60" : row.duplicate_of ? "bg-sunken/70 text-ink-3" : "";
  const missing = rowMissing(row);
  const conflict = hasStatusConflict(row);
  const notesId = `row-${row.row_number}-issues`;
  const notes = [
    ...(row.duplicate_of ? [{ level: "duplicate", message: `Duplicate: ${row.duplicate_of}` }] : []),
    ...liveIssues(row),
  ];

  return (
    <>
      <tr className={`border-t border-line align-top ${tint}`}>
        <td className="py-2.5 pr-2 pl-5">
          <input
            type="checkbox"
            aria-label={`Include row ${row.row_number}`}
            checked={row.include}
            onChange={(e) => onChange({ include: e.target.checked })}
            className="checkbox mt-2"
          />
        </td>
        <td className="px-2 py-2.5 pt-4 text-xs text-ink-3 tabular-nums">{row.row_number}</td>
        {TEXT_COLUMNS.map((c) => (
          <td key={c.key} className="px-2 py-2">
            <input
              value={row[c.key] ?? ""}
              onChange={(e) => onChange({ [c.key]: e.target.value || null })}
              className={cellClass(missing.has(c.key as NudgedField))}
            />
          </td>
        ))}
        <td className="px-2 py-2.5">
          <select
            aria-label={`Status, row ${row.row_number}`}
            aria-invalid={conflict || undefined}
            aria-describedby={conflict ? notesId : undefined}
            value={row.status}
            onChange={(e) => onChange({ status: e.target.value as ConnectionStatus })}
            className={conflict ? `${inputBase} border-danger` : cellClass(missing.has("status"))}
          >
            <option value="unknown">Unknown (fill in later)</option>
            <option value="not_connected">Not connected</option>
            <option value="pending">Pending</option>
            <option value="connected">Connected</option>
          </select>
        </td>
        <td className="px-2 py-2.5">
          {/* Empty means the default date, used as a connected row's connected date. */}
          <input
            type="date"
            aria-label={`Date connected, row ${row.row_number}`}
            aria-invalid={conflict || undefined}
            aria-describedby={conflict ? notesId : undefined}
            max={todayIso()}
            value={row.connected_at ?? ""}
            title={row.connected_at ? undefined : `Uses default date (${defaultDate})`}
            onChange={(e) => onChange({ connected_at: e.target.value || null })}
            className={`${conflict ? `${inputBase} border-danger` : cellClass(missing.has("connected_at"))} ${row.connected_at ? "" : "text-ink-3"}`}
          />
        </td>
        <td className="px-2 py-2.5">
          {isConnected(row) ? (
            <select
              aria-label={`Connected via, row ${row.row_number}`}
              value={row.interaction_type ?? ""}
              onChange={(e) => onChange({ interaction_type: (e.target.value || null) as LoggableInteractionType | null })}
              className={cellClass(false)}
            >
              <option value="">{TYPE_LABELS[batchType]} (default)</option>
              {INTERACTION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="block pt-2 text-xs text-ink-3">No interaction</span>
          )}
        </td>
        <td className="py-2.5 pr-5 pl-2">
          <textarea
            value={row.notes_summary ?? ""}
            rows={2}
            onChange={(e) => onChange({ notes_summary: e.target.value || null })}
            className={`${cellClass(missing.has("notes_summary"))} min-w-64`}
          />
        </td>
      </tr>
      {notes.length > 0 && (
        <tr className={tint}>
          <td />
          <td colSpan={12} className="px-2 pb-3">
            <ul id={notesId} className="space-y-0.5 text-xs">
              {notes.map((n, i) => (
                <li
                  key={i}
                  className={
                    n.level === "error"
                      ? "text-danger"
                      : n.level === "warning"
                        ? "text-mark-ink"
                        : "text-ink-3"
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
  const stats = [
    { label: "imported", value: result.created, tone: "text-accent" },
    { label: "duplicates skipped", value: result.duplicates, tone: "text-ink" },
    { label: "failed", value: result.failed, tone: result.failed ? "text-danger" : "text-ink" },
  ];

  return (
    <section className="card animate-rise overflow-hidden">
      <dl className="grid grid-cols-3 divide-x divide-line border-b border-line">
        {stats.map((s) => (
          <div key={s.label} className="px-5 py-6 sm:px-6">
            <dd className={`font-display text-4xl font-medium tabular-nums ${s.tone}`}>{s.value}</dd>
            <dt className="mt-1 text-sm text-ink-2">{s.label}</dt>
          </div>
        ))}
      </dl>
      {skipped.length > 0 && (
        <ul className="max-h-64 space-y-1 overflow-y-auto border-b border-line px-5 py-4 text-sm sm:px-6">
          {skipped.map((r) => (
            <li key={r.row_number} className={r.outcome === "failed" ? "text-danger" : "text-ink-3"}>
              <span className="tabular-nums">Row {r.row_number}</span>: {r.message}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2 p-5 sm:p-6">
        {result.created > 0 && (
          <Link to="/connections/review" className="btn btn-primary">
            Fill in missing info
            <Icon name="forward" />
          </Link>
        )}
        <Link to="/connections" className="btn btn-secondary">
          View people
        </Link>
        <button type="button" onClick={onAgain} className="btn btn-ghost">
          Import another file
        </button>
      </div>
    </section>
  );
}
