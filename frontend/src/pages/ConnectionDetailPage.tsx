import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import { ConnectionForm } from "../components/ConnectionForm";
import { Icon, type IconName } from "../components/Icon";
import { InteractionForm } from "../components/InteractionForm";
import { MissingInfoForm } from "../components/MissingInfoForm";
import { StatusBadge, STATUS_LABELS } from "../components/StatusBadge";
import { Alert, Avatar, Loading } from "../components/ui";
import {
  connectionName,
  daysFromToday,
  formatDate,
  formatDateTime,
  formatDay,
  missingSummary,
  relativeDay,
  roleLine,
} from "../lib/utils";
import type { Connection, ConnectionUpdate, Interaction } from "../types";

export function ConnectionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [connection, setConnection] = useState<Connection | null>(null);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [conn, ints] = await Promise.all([
        api.getConnection(id),
        api.listInteractions(id),
      ]);
      setConnection(conn);
      setInteractions(ints);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load connection");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async () => {
    if (!id || !confirm("Delete this connection? This cannot be undone.")) return;
    setDeleting(true);
    try {
      await api.deleteConnection(id);
      navigate("/connections");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
      setDeleting(false);
    }
  };

  if (loading) return <Loading label="Loading person" rows={3} />;

  if (error && !connection) return <Alert>{error}</Alert>;

  if (!connection) return null;

  const missing = connection.missing_fields;
  const name = connectionName(connection.first_name, connection.last_name);
  const role = roleLine(connection.job_title, connection.company);
  const saveFlag = async (changes: ConnectionUpdate) => {
    try {
      setConnection(await api.updateConnection(connection.id, changes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  };

  return (
    <div className="space-y-10">
      <header>
        <Link
          to="/connections"
          className="-ml-1 mb-6 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm text-ink-3 transition-colors hover:text-ink"
        >
          <Icon name="back" className="size-3.5" />
          People
        </Link>

        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-5">
            <Avatar first={connection.first_name} last={connection.last_name} seed={connection.id} size="lg" />
            <div className="min-w-0 pt-1">
              <h1 className="font-display text-3xl leading-tight font-medium text-balance sm:text-4xl">{name}</h1>
              <p className="mt-1 text-ink-2">{role || "No role on file"}</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <StatusBadge status={connection.status} />
                {connection.email && (
                  <ContactLink href={`mailto:${connection.email}`} icon="mail" label={`Email ${name}`}>
                    {connection.email}
                  </ContactLink>
                )}
                {connection.phone_number && (
                  <ContactLink href={`tel:${connection.phone_number}`} icon="phone" label={`Call ${name}`}>
                    {connection.phone_number}
                  </ContactLink>
                )}
                {connection.linkedin_url && (
                  <ContactLink href={connection.linkedin_url} icon="linkedin" label={`${name} on LinkedIn`} external>
                    LinkedIn
                  </ContactLink>
                )}
              </div>
            </div>
          </div>

          {!editing && (
            <div className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => setEditing(true)} className="btn btn-secondary">
                <Icon name="edit" className="size-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="btn btn-danger"
                aria-label="Delete connection"
              >
                <Icon name="trash" className="size-3.5" />
                <span className="sm:sr-only">{deleting ? "Deleting…" : "Delete"}</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {error && <Alert>{error}</Alert>}

      <div className="grid gap-10 lg:grid-cols-[1fr_19rem] lg:gap-12">
        <div className="min-w-0 space-y-10">
          {!editing && missing.length > 0 && (
            <section className="rounded-2xl border border-mark bg-mark-soft p-5 sm:p-6">
              <h2 className="flex items-center gap-2 font-display text-lg font-medium">
                <Icon name="highlighter" className="size-[18px] text-mark-ink" />
                A few gaps
              </h2>
              <p className="mt-1 text-sm text-pretty text-ink-2">
                Add <span className="marked">{missingSummary(missing)}</span> so you remember who
                this is and when to follow up. Fill in what you know; the rest can wait.
              </p>
              <div className="mt-5">
                <MissingInfoForm
                  key={connection.updated_at}
                  connection={connection}
                  submitLabel="Save"
                  // Reload history too: choosing a status records a change.
                  onSaved={() => void load()}
                />
              </div>
            </section>
          )}

          {editing ? (
            <section className="card p-5 sm:p-7">
              <h2 className="mb-6 font-display text-xl font-medium">Edit details</h2>
              <ConnectionForm
                initial={connection}
                submitLabel="Save changes"
                onCancel={() => setEditing(false)}
                onSubmit={async (data) => {
                  const updated = await api.updateConnection(connection.id, data);
                  setConnection(updated);
                  setEditing(false);
                }}
              />
            </section>
          ) : (
            <>
              {connection.notes_summary && (
                <section aria-labelledby="notes-heading">
                  <h2 id="notes-heading" className="eyebrow mb-3">
                    Notes
                  </h2>
                  <p className="border-l-2 border-mark pl-4 text-[15px] leading-relaxed whitespace-pre-wrap text-ink">
                    {connection.notes_summary}
                  </p>
                </section>
              )}

              <section aria-labelledby="details-heading">
                <h2 id="details-heading" className="eyebrow mb-3">
                  Details
                </h2>
                <dl className="card grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0">
                  <Detail label="Email" value={connection.email} />
                  <Detail label="Phone" value={connection.phone_number} />
                  <Detail
                    label="LinkedIn"
                    missing={missing.includes("linkedin_url")}
                    value={
                      connection.linkedin_url ? (
                        <a href={connection.linkedin_url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
                          View profile
                          <Icon name="external" className="size-3" />
                        </a>
                      ) : connection.linkedin_not_applicable ? (
                        <NotApplicable onUndo={() => void saveFlag({ linkedin_not_applicable: false })} />
                      ) : null
                    }
                  />
                  <Detail
                    label="Company"
                    missing={missing.includes("company")}
                    value={
                      connection.company ||
                      (connection.company_not_applicable ? (
                        <NotApplicable onUndo={() => void saveFlag({ company_not_applicable: false })} />
                      ) : null)
                    }
                  />
                  <Detail label="Job title" value={connection.job_title} />
                  <Detail label="How you met" value={connection.source} />
                </dl>
              </section>
            </>
          )}

          <section aria-labelledby="timeline-heading">
            <h2 id="timeline-heading" className="eyebrow mb-4">
              Timeline
            </h2>
            {interactions.length === 0 ? (
              <p className="text-sm text-ink-3">Nothing logged yet. Your first conversation goes here.</p>
            ) : (
              <ol className="relative space-y-6 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-line-strong">
                {interactions.map((i) => (
                  <TimelineItem key={i.id} interaction={i} />
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-10 lg:self-start">
          <FollowUpCard connection={connection} />

          <section className="card p-5" aria-labelledby="log-heading">
            <h2 id="log-heading" className="mb-5 font-display text-lg font-medium">
              Log an interaction
            </h2>
            <InteractionForm
              onSubmit={async (data) => {
                await api.createInteraction(connection.id, data);
                await load();
              }}
            />
          </section>
        </aside>
      </div>
    </div>
  );
}

function ContactLink({
  href,
  icon,
  label,
  external = false,
  children,
}: {
  href: string;
  icon: IconName;
  label: string;
  external?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      aria-label={label}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="inline-flex max-w-full items-center gap-1.5 truncate text-[13px] text-ink-2 transition-colors hover:text-accent"
    >
      <Icon name={icon} className="size-3.5" />
      <span className="truncate">{children}</span>
    </a>
  );
}

function FollowUpCard({ connection }: { connection: Connection }) {
  const next = connection.next_followup_at;
  const days = next ? daysFromToday(next) : null;
  const dateMissing = connection.missing_fields.includes("connected_on");

  return (
    <section className="card overflow-hidden" aria-labelledby="followup-heading">
      <div className={`px-5 pt-5 pb-4 ${days !== null && days <= 0 ? "bg-due-soft" : ""}`}>
        <h2 id="followup-heading" className="eyebrow">
          Next follow-up
        </h2>
        {next ? (
          <>
            <p className={`mt-1.5 font-display text-2xl font-medium ${days! <= 0 ? "text-due" : ""}`}>
              {days === 0 ? "Today" : days! < 0 ? `Due ${relativeDay(next)}` : relativeDay(next)}
            </p>
            <p className="text-sm text-ink-3">{formatDate(next)}</p>
          </>
        ) : (
          <p className="mt-1.5 text-sm text-ink-2">
            None scheduled. Logging an interaction sets one.
          </p>
        )}
      </div>
      <dl className="divide-y divide-line border-t border-line text-sm">
        <div className="flex justify-between gap-4 px-5 py-3">
          <dt className="text-ink-3">Connected</dt>
          <dd className="text-right font-medium">
            {dateMissing ? <span className="marked">Missing</span> : formatDay(connection.connected_on)}
          </dd>
        </div>
        <div className="flex justify-between gap-4 px-5 py-3">
          <dt className="text-ink-3">Last contact</dt>
          <dd className="text-right font-medium" title={formatDate(connection.last_contacted_at)}>
            {connection.last_contacted_at ? relativeDay(connection.last_contacted_at) : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function TimelineItem({ interaction: i }: { interaction: Interaction }) {
  const isStatus = i.interaction_type === "status_change";
  const title = isStatus
    ? i.status_from
      ? "Status changed"
      : "Added to your network"
    : i.interaction_type[0].toUpperCase() + i.interaction_type.slice(1);

  return (
    <li className="relative pl-7">
      <span
        aria-hidden="true"
        className={`absolute top-1.5 left-0 size-[11px] rounded-full ring-4 ring-paper ${
          isStatus ? "border-2 border-line-strong bg-paper" : "bg-accent"
        }`}
      />
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <p className={`text-sm font-medium ${isStatus ? "text-ink-2" : ""}`}>
          {title}
          {i.outreach_method && <span className="font-normal text-ink-3"> via {i.outreach_method}</span>}
        </p>
        <time dateTime={i.interaction_date} className="text-xs text-ink-3 tabular-nums" title={formatDateTime(i.interaction_date)}>
          {formatDate(i.interaction_date)}
        </time>
      </div>
      {i.status_to && (
        <p className="mt-1 text-[13px] text-ink-3">
          {i.status_from && (
            <>
              {STATUS_LABELS[i.status_from]}
              <span aria-hidden="true" className="mx-1.5">
                →
              </span>
              <span className="sr-only">to </span>
            </>
          )}
          <span className="font-medium text-ink-2">{STATUS_LABELS[i.status_to]}</span>
        </p>
      )}
      {i.message && (
        <p className="mt-2 rounded-xl bg-surface px-4 py-3 text-sm whitespace-pre-wrap text-ink shadow-[0_0_0_1px_var(--color-line)]">
          {i.message}
        </p>
      )}
    </li>
  );
}

function Detail({
  label,
  value,
  missing = false,
}: {
  label: string;
  value: ReactNode;
  missing?: boolean;
}) {
  return (
    <div className="min-w-0 px-5 py-3.5 sm:[&:nth-child(n+3)]:border-t sm:[&:nth-child(n+3)]:border-line">
      <dt className="text-[13px] text-ink-3">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium">
        {value || (missing ? <span className="marked">Missing</span> : <span className="text-ink-3">—</span>)}
      </dd>
    </div>
  );
}

function NotApplicable({ onUndo }: { onUndo: () => void }) {
  return (
    <span className="font-normal text-ink-3">
      Doesn't have one{" "}
      <button type="button" onClick={onUndo} className="link cursor-pointer text-[13px]">
        Undo
      </button>
    </span>
  );
}
