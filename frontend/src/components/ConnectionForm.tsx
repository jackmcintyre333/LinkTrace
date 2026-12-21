import { useEffect, useState, type FormEvent } from "react";
import { DEFAULT_FOLLOWUP } from "../lib/followup";
import { todayIso } from "../lib/utils";
import type { ConnectionCreate, ConnectionStatus } from "../types";
import {
  FirstInteractionFields,
  firstInteractionChanges,
  initialFirstInteraction,
  type FirstInteractionValue,
} from "./FirstInteractionFields";
import { Icon } from "./Icon";
import { StatusDot } from "./StatusBadge";
import { Alert, Choice } from "./ui";

interface ConnectionFormProps {
  initial?: ConnectionCreate;
  submitLabel: string;
  onSubmit: (data: ConnectionCreate) => Promise<void>;
  onEnrich?: (linkedinUrl: string) => Promise<Partial<ConnectionCreate>>;
  onCancel?: () => void;
  /** Called with the form's values as they change (the onboarding tour follows along). */
  onFormChange?: (form: ConnectionCreate) => void;
}

type ChoosableStatus = Exclude<ConnectionStatus, "unknown">;

const STATUS_OPTIONS: { value: ChoosableStatus; label: string }[] = [
  { value: "not_connected", label: "Not connected" },
  { value: "pending", label: "Pending" },
  { value: "connected", label: "Connected" },
];

export function ConnectionForm({
  initial = {},
  submitLabel,
  onSubmit,
  onEnrich,
  onCancel,
  onFormChange,
}: ConnectionFormProps) {
  const [form, setForm] = useState<ConnectionCreate>({
    status: "not_connected",
    ...initial,
  });
  const [linkedinInput, setLinkedinInput] = useState("");
  const [enriching, setEnriching] = useState(false);
  const [enrichMessage, setEnrichMessage] = useState<string | null>(null);
  const [first, setFirst] = useState<FirstInteractionValue>(() =>
    // Add person / Edit: prompt to log the first interaction by default.
    initialFirstInteraction(DEFAULT_FOLLOWUP, "log"),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onFormChange?.(form);
  }, [form, onFormChange]);

  // Becoming connected here asks about the first interaction and the follow-up.
  // (Only connected people have a follow-up, so there's none to keep.)
  const becomingConnected = form.status === "connected" && initial.status !== "connected";
  const logging = becomingConnected && first.mode === "log";

  const update = (field: keyof ConnectionCreate, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value || null }));
  };

  const handleEnrich = async () => {
    if (!onEnrich || !linkedinInput.trim()) return;
    setEnriching(true);
    setEnrichMessage(null);
    setError(null);
    try {
      const enriched = await onEnrich(linkedinInput.trim());
      setForm((prev) => ({
        ...prev,
        ...enriched,
        linkedin_url: enriched.linkedin_url ?? linkedinInput.trim(),
      }));
      setEnrichMessage(
        enriched.job_title
          ? "Filled in from LinkedIn. Check it over below."
          : "We took the name from the URL. Add the rest below.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrichment failed");
    } finally {
      setEnriching(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // Never echo the stored follow-up back: an overdue date would be rejected.
    const data: ConnectionCreate = { ...form };
    delete data.next_followup_at;
    if (becomingConnected) {
      const changes = firstInteractionChanges(first, form.connected_on);
      if (typeof changes === "string") {
        setError(changes);
        return;
      }
      Object.assign(data, changes);
      // A logged interaction's date is when they connected.
      if (logging) data.connected_on = first.draft.day;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = (status: ChoosableStatus) =>
    setForm((prev) => ({
      ...prev,
      status,
      // Most people add someone the day they connect; editable below.
      connected_on: status === "connected" && !prev.connected_on ? todayIso() : prev.connected_on,
    }));

  const connectedOnField = (
    <Field
      label="When you connected"
      type="date"
      max={todayIso()}
      value={form.connected_on ?? ""}
      onChange={(v) => update("connected_on", v)}
    />
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {onEnrich && (
        <div className="rounded-2xl bg-sunken p-5" data-tour="form-linkedin">
          <label htmlFor="enrich-url" className="label flex items-center gap-2">
            <Icon name="sparkle" className="size-4 text-accent" />
            Start from a LinkedIn profile
          </label>
          <p className="hint">Paste their profile link and we'll fill in what we can.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              id="enrich-url"
              type="url"
              value={linkedinInput}
              onChange={(e) => setLinkedinInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleEnrich();
                }
              }}
              placeholder="linkedin.com/in/jane-doe"
              className="input mt-0 flex-1"
            />
            <button
              type="button"
              onClick={() => void handleEnrich()}
              disabled={enriching || !linkedinInput.trim()}
              className="btn btn-secondary"
            >
              {enriching ? "Filling in…" : "Fill in"}
            </button>
          </div>
          {enrichMessage && (
            <p role="status" className="mt-3 flex items-center gap-1.5 text-sm text-accent">
              <Icon name="check" className="size-4" />
              {enrichMessage}
            </p>
          )}
        </div>
      )}

      <FormSection title="Who they are">
        <div data-tour="form-name" className={PAIR}>
          <Field label="First name" autoComplete="off" value={form.first_name ?? ""} onChange={(v) => update("first_name", v)} />
          <Field label="Last name" autoComplete="off" value={form.last_name ?? ""} onChange={(v) => update("last_name", v)} />
        </div>
        <div data-tour="form-work" className={PAIR}>
          <Field label="Job title" value={form.job_title ?? ""} onChange={(v) => update("job_title", v)} />
          <Field label="Company" value={form.company ?? ""} onChange={(v) => update("company", v)} />
        </div>
      </FormSection>

      <FormSection title="How to reach them" tour="form-contact">
        <Field label="Email" type="email" value={form.email ?? ""} onChange={(v) => update("email", v)} />
        <Field label="Phone" type="tel" value={form.phone_number ?? ""} onChange={(v) => update("phone_number", v)} />
        <Field
          label="LinkedIn URL"
          type="url"
          value={form.linkedin_url ?? ""}
          onChange={(v) => update("linkedin_url", v)}
          className="sm:col-span-2"
        />
      </FormSection>

      <FormSection title="Where things stand">
        <div className="sm:col-span-2" data-tour="form-status">
          <Choice
            name="status"
            legend="Status"
            value={form.status === "unknown" ? "" : (form.status ?? "not_connected")}
            onChange={setStatus}
            options={STATUS_OPTIONS.map((o) => ({
              value: o.value,
              label: (
                <>
                  <StatusDot status={o.value} />
                  {o.label}
                </>
              ),
            }))}
            hint={
              // Only imported connections can be unknown, and can't go back to it.
              form.status === "unknown" ? "Your import didn't say. Pick one." : undefined
            }
          />
        </div>
        {becomingConnected ? (
          <div className="rounded-2xl bg-sunken p-5 sm:col-span-2">
            <FirstInteractionFields value={first} onChange={setFirst} noInteraction={connectedOnField} connectedDay={form.connected_on} />
          </div>
        ) : (
          form.status === "connected" && connectedOnField
        )}
        <Field
          label="How you met"
          placeholder="Conference, intro from Sam, …"
          value={form.source ?? ""}
          onChange={(v) => update("source", v)}
          tour="form-source"
          className={form.status === "connected" && !becomingConnected ? "" : "sm:col-span-2"}
        />
        <div className="sm:col-span-2" data-tour="form-notes">
          <label htmlFor="notes" className="label">
            General personal details
          </label>
          <textarea
            id="notes"
            value={form.notes_summary ?? ""}
            onChange={(e) => update("notes_summary", e.target.value)}
            rows={4}
            placeholder="What you talked about, what they care about, how you could help each other…"
            className="input resize-y"
          />
        </div>
      </FormSection>

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-6">
        <button type="submit" disabled={saving} className="btn btn-primary" data-tour="form-submit">
          {saving ? "Saving…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn btn-ghost">
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

// Two fields side by side that the tour highlights together, laid out like the rest of the grid.
const PAIR = "grid gap-x-4 gap-y-5 sm:col-span-2 sm:grid-cols-2";

function FormSection({ title, tour, children }: { title: string; tour?: string; children: React.ReactNode }) {
  return (
    <section data-tour={tour}>
      <h3 className="eyebrow mb-4">{title}</h3>
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  className = "",
  tour,
  ...rest
}: {
  label: string;
  tour?: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  const id = `field-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div className={className} data-tour={tour}>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} className="input" {...rest} />
    </div>
  );
}
