import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api/client";
import { DEFAULT_FOLLOWUP } from "../lib/followup";
import { MISSING_FIELD_LABELS, todayIso } from "../lib/utils";
import type { Connection, ConnectionStatus, ConnectionUpdate, MissingField } from "../types";
import {
  FirstInteractionFields,
  firstInteractionChanges,
  initialFirstInteraction,
  type FirstInteractionValue,
} from "./FirstInteractionFields";
import { Icon } from "./Icon";
import { StatusDot } from "./StatusBadge";
import { Alert, Choice } from "./ui";

interface MissingInfoFormProps {
  connection: Connection;
  submitLabel: string;
  onSaved: (updated: Connection) => void;
  /** Extra buttons next to Save, e.g. Skip in the walkthrough. */
  actions?: ReactNode;
  /** Told when choosing Connected opens the first-interaction block, so the page can hide its own log form. */
  onBecomingConnectedChange?: (becomingConnected: boolean) => void;
}

type ChoosableStatus = Exclude<ConnectionStatus, "unknown">;

/**
 * Inputs for only the fields a connection is missing. Nothing is required:
 * whatever is filled in is saved, and the rest stays flagged.
 */
export function MissingInfoForm({
  connection,
  submitLabel,
  onSaved,
  actions,
  onBecomingConnectedChange,
}: MissingInfoFormProps) {
  const missing = connection.missing_fields;
  const [status, setStatus] = useState<ChoosableStatus | "">("");
  const [connectedOn, setConnectedOn] = useState("");
  const [notes, setNotes] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [noLinkedin, setNoLinkedin] = useState(false);
  const [company, setCompany] = useState("");
  const [noCompany, setNoCompany] = useState(false);
  const [first, setFirst] = useState<FirstInteractionValue>(() => initialFirstInteraction(DEFAULT_FOLLOWUP));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  // Becoming connected here asks about the first interaction and the follow-up.
  const becomingConnected = status === "connected" && connection.status !== "connected";
  const logging = becomingConnected && first.mode === "log";

  // Choosing "Connected" here also asks when, if we don't know yet. A logged
  // interaction's date is used instead.
  const askDate =
    !logging && (missing.includes("connected_on") || (status === "connected" && !connection.connected_on));
  // "No interaction yet" counts the follow-up from when they connected.
  const connectedDay = askDate ? connectedOn : connection.connected_on;
  // Becoming connected with no date given saves today, so the date isn't a gap then.
  const dateDefaultsToday = becomingConnected && askDate;
  const firstChanges = becomingConnected ? firstInteractionChanges(first, connectedDay) : {};

  const changes: ConnectionUpdate = {};
  if (status) changes.status = status;
  if (typeof firstChanges !== "string") Object.assign(changes, firstChanges);
  if (logging) changes.connected_on = first.draft.day;
  if (askDate && connectedOn) changes.connected_on = connectedOn;
  if (notes.trim()) changes.notes_summary = notes.trim();
  if (linkedin.trim()) changes.linkedin_url = linkedin.trim();
  else if (noLinkedin) changes.linkedin_not_applicable = true;
  if (company.trim()) changes.company = company.trim();
  else if (noCompany) changes.company_not_applicable = true;
  const hasChanges = Object.keys(changes).length > 0;

  useEffect(() => {
    onBecomingConnectedChange?.(becomingConnected);
    return () => onBecomingConnectedChange?.(false);
  }, [becomingConnected, onBecomingConnectedChange]);

  // What each missing item will be once saved; drives the checklist, the field markers and the save hint.
  const filled: Record<MissingField, boolean> = {
    status: !!changes.status,
    connected_on: !!changes.connected_on,
    notes_summary: !!changes.notes_summary,
    linkedin_url: !!(changes.linkedin_url || changes.linkedin_not_applicable),
    company: !!(changes.company || changes.company_not_applicable),
  };
  const checklist = missing.filter((f) => !(f === "connected_on" && dateDefaultsToday));
  const done = checklist.filter((f) => filled[f]).map((f) => MISSING_FIELD_LABELS[f]);
  const left = checklist.filter((f) => !filled[f]).map((f) => MISSING_FIELD_LABELS[f]);
  if (dateDefaultsToday && !connectedOn) done.push("today as when you connected");
  const saveHint = !hasChanges
    ? "Fill in at least one item to save."
    : `Saves ${listing(done.length ? done : ["your changes"])}${logging ? " and logs the first interaction" : ""}.` +
      (left.length ? ` ${listing(left)} can wait.` : "");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!hasChanges) return;
    if (typeof firstChanges === "string") {
      setError(firstChanges);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.updateConnection(connection.id, changes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const dateField = (
    <div>
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-date`} className="label">
          {MISSING_FIELD_LABELS.connected_on}
        </label>
        {(!dateDefaultsToday || filled.connected_on) && <Needed done={filled.connected_on} />}
      </div>
      <div className="mt-1.5 flex gap-2">
        <input
          id={`${id}-date`}
          type="date"
          value={connectedOn}
          max={todayIso()}
          onChange={(e) => setConnectedOn(e.target.value)}
          className={`input mt-0 ${dateDefaultsToday ? "" : "input-marked"}`}
        />
        <button type="button" onClick={() => setConnectedOn(todayIso())} className="btn btn-secondary">
          Today
        </button>
      </div>
      <p className="hint">{dateDefaultsToday ? "Leave blank for today." : "Roughly is fine."}</p>
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {checklist.length > 0 && (
        <div>
          <p id={`${id}-needed`} className="text-sm font-medium">
            Still needed
          </p>
          <ul aria-labelledby={`${id}-needed`} className="mt-1.5 flex flex-wrap gap-1.5">
            {checklist.map((f) => (
              <li
                key={f}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[13px] font-medium ${
                  filled[f] ? "bg-accent-soft text-accent" : "bg-mark text-mark-ink"
                }`}
              >
                {filled[f] && <Icon name="check" className="size-3" />}
                {MISSING_FIELD_LABELS[f]}
                <span className="sr-only">{filled[f] ? " (filled in)" : " (missing)"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {missing.includes("status") && (
        <Choice
          name={`${id}-status`}
          legend={
            <span className="flex items-center gap-2">
              Where do things stand?
              <Needed done={filled.status} />
            </span>
          }
          value={status}
          onChange={setStatus}
          hint="Pending means you've reached out but haven't heard back."
          options={(
            [
              ["connected", "Connected"],
              ["pending", "Pending"],
              ["not_connected", "Not connected"],
            ] as const
          ).map(([value, label]) => ({
            value,
            label: (
              <>
                <StatusDot status={value} />
                {label}
              </>
            ),
          }))}
        />
      )}

      {askDate && !becomingConnected && dateField}

      {becomingConnected && (
        <div data-first-interaction className="scroll-mt-20 lg:scroll-mt-6 rounded-2xl bg-sunken p-5">
          <FirstInteractionFields
            value={first}
            onChange={setFirst}
            noInteraction={askDate && dateField}
            connectedDay={connectedDay}
          />
        </div>
      )}

      {missing.includes("notes_summary") && (
        <div>
          <div className="flex items-center gap-2">
            <label htmlFor={`${id}-notes`} className="label">
              {MISSING_FIELD_LABELS.notes_summary}{" "}
              <span className="font-normal text-ink-3">(Useful information to help remember who this person is)</span>
            </label>
            <Needed done={filled.notes_summary} />
          </div>
          <textarea
            id={`${id}-notes`}
            value={notes}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="How you know them, what you talked about, how they could help."
            className="input input-marked resize-y"
          />
        </div>
      )}

      {missing.includes("linkedin_url") && (
        <NotApplicableField
          id={`${id}-linkedin`}
          label={MISSING_FIELD_LABELS.linkedin_url}
          value={linkedin}
          onChange={setLinkedin}
          notApplicable={noLinkedin}
          onNotApplicable={setNoLinkedin}
          placeholder="linkedin.com/in/…"
          done={filled.linkedin_url}
          noneLabel="They're not on LinkedIn"
        />
      )}

      {missing.includes("company") && (
        <NotApplicableField
          id={`${id}-company`}
          label={MISSING_FIELD_LABELS.company}
          value={company}
          onChange={setCompany}
          notApplicable={noCompany}
          onNotApplicable={setNoCompany}
          noneLabel="Doesn't apply"
          done={filled.company}
        />
      )}

      {error && <Alert>{error}</Alert>}

      <div className="pt-1">
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving || !hasChanges}
            aria-describedby={`${id}-save-hint`}
            className="btn btn-primary"
          >
            {saving ? "Saving…" : submitLabel}
          </button>
          {actions}
        </div>
        <p id={`${id}-save-hint`} className="hint" aria-live="polite">
          {saveHint}
        </p>
      </div>
    </form>
  );
}

function NotApplicableField({
  id,
  label,
  value,
  onChange,
  notApplicable,
  onNotApplicable,
  placeholder,
  noneLabel,
  done,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  notApplicable: boolean;
  onNotApplicable: (value: boolean) => void;
  placeholder?: string;
  noneLabel: string;
  done: boolean;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="label">
          {label}
        </label>
        <Needed done={done} />
      </div>
      <input
        id={id}
        value={value}
        disabled={notApplicable}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`input ${notApplicable ? "" : "input-marked"}`}
      />
      <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm text-ink-2">
        <input
          type="checkbox"
          checked={notApplicable}
          onChange={(e) => onNotApplicable(e.target.checked)}
          className="checkbox"
        />
        {noneLabel}
      </label>
    </div>
  );
}

/** Marks a missing field's label: "Needed" until it's filled in, then a tick. */
function Needed({ done }: { done: boolean }) {
  return done ? (
    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-accent">
      <Icon name="check" className="size-3" />
      Filled in
    </span>
  ) : (
    <span className="marked text-[12px] font-medium">Needed</span>
  );
}

/** "A", "A and B", "A, B and C". */
function listing(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
