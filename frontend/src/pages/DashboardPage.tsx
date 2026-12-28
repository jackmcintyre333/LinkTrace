import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { STATUS_LABELS, StatusDot } from "../components/StatusBadge";
import { Alert, Avatar, EmptyState, Loading, rise } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import {
  connectionName,
  daysFromToday,
  formatDate,
  greeting,
  plural,
  relativeDay,
  roleLine,
} from "../lib/utils";
import type { Connection, ConnectionStatus, ReminderItem } from "../types";

const COMING_UP_DAYS = 30;

export function DashboardPage() {
  const { user } = useAuth();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [conns, rems] = await Promise.all([
          api.listConnections(),
          api.upcomingReminders(),
        ]);
        setConnections(conns);
        setReminders(rems);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <Loading label="Loading your day" />;
  if (error) return <Alert>{error}</Alert>;

  const needsInfo = connections.filter((c) => c.missing_fields.length > 0).length;
  const dueIds = new Set(reminders.map((r) => r.connection_id));
  const comingUp = connections
    .filter((c) => {
      if (!c.next_followup_at || dueIds.has(c.id)) return false;
      const days = daysFromToday(c.next_followup_at);
      return days > 0 && days <= COMING_UP_DAYS;
    })
    .sort((a, b) => a.next_followup_at!.localeCompare(b.next_followup_at!));
  const recent = [...connections]
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 5);

  const today = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="space-y-12">
      <header data-tour="today-header">
        <p className="eyebrow">{today}</p>
        <h1 className="mt-2 font-display text-[2.4rem] leading-[1.1] font-medium text-balance sm:text-5xl">
          {greeting()}
          {user?.first_name ? `, ${user.first_name}` : ""}.
        </h1>
        <p className="mt-3 max-w-xl text-lg text-pretty text-ink-2">
          <Summary due={reminders.length} total={connections.length} needsInfo={needsInfo} />
        </p>
      </header>

      {connections.length === 0 ? (
        <EmptyState
          icon="people"
          title="No one here yet"
          action={
            <>
              <Link to="/connections/new" className="btn btn-primary">
                <Icon name="plus" />
                Add a person
              </Link>
              <Link to="/connections/import" className="btn btn-secondary">
                <Icon name="upload" />
                Import a sheet
              </Link>
            </>
          }
        >
          Add the people you've met, or bring them in from a spreadsheet. LinkTrace will tell you
          when it's been too long.
        </EmptyState>
      ) : (
        <div className="grid gap-10 lg:grid-cols-[1fr_17rem] lg:gap-12">
          <div className="min-w-0 space-y-10">
            <section aria-labelledby="due-heading">
              <SectionHeading id="due-heading" count={reminders.length}>
                Reach out
              </SectionHeading>
              {reminders.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line-strong px-5 py-6 text-sm text-ink-2">
                  Nobody is waiting on you. Follow-ups appear here when they come due.
                </p>
              ) : (
                <ul className="card divide-y divide-line overflow-hidden">
                  {reminders.map((r, i) => (
                    <li key={r.connection_id} className="animate-rise" style={rise(i)}>
                      <Link
                        to={`/connections/${r.connection_id}`}
                        className="group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-sunken/60"
                      >
                        <Avatar first={r.first_name} last={r.last_name} seed={r.connection_id} />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{connectionName(r.first_name, r.last_name)}</p>
                          <p className="truncate text-sm text-ink-3">
                            {r.notes_summary || "No notes yet"}
                          </p>
                        </div>
                        <DueLabel iso={r.next_followup_at} />
                        <Icon
                          name="forward"
                          className="hidden size-4 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 sm:block"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {needsInfo > 0 && (
              <MissingInfoCallout needsInfo={needsInfo} total={connections.length} />
            )}

            {comingUp.length > 0 && (
              <section aria-labelledby="soon-heading">
                <SectionHeading id="soon-heading" count={comingUp.length}>
                  Coming up
                </SectionHeading>
                <ul className="space-y-1">
                  {comingUp.slice(0, 6).map((c) => (
                    <li key={c.id}>
                      <PersonRow connection={c} meta={relativeDay(c.next_followup_at)} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <aside className="min-w-0 space-y-10">
            <NetworkShape connections={connections} />

            <section aria-labelledby="recent-heading">
              <SectionHeading id="recent-heading">Recently updated</SectionHeading>
              <ul className="-mx-2 space-y-0.5">
                {recent.map((c) => (
                  <li key={c.id}>
                    <PersonRow connection={c} compact />
                  </li>
                ))}
              </ul>
              <Link to="/connections" className="link mt-3 inline-flex items-center gap-1 text-sm">
                People
                <Icon name="forward" className="size-3.5" />
              </Link>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

function Summary({ due, total, needsInfo }: { due: number; total: number; needsInfo: number }) {
  if (total === 0) return <>Let's add your first person.</>;
  const parts: string[] = [];
  parts.push(
    due === 0
      ? "You're all caught up on follow-ups."
      : `${plural(due, "person is", "people are")} due a follow-up.`,
  );
  if (needsInfo > 0) parts.push(`${plural(needsInfo, "profile has", "profiles have")} gaps to fill.`);
  return <>{parts.join(" ")}</>;
}

function SectionHeading({
  id,
  count,
  children,
}: {
  id: string;
  count?: number;
  children: string;
}) {
  return (
    <div className="mb-4 flex items-baseline gap-2.5">
      <h2 id={id} className="font-display text-xl font-medium">
        {children}
      </h2>
      {count !== undefined && count > 0 && (
        <span className="text-sm tabular-nums text-ink-3">{count}</span>
      )}
    </div>
  );
}

function DueLabel({ iso }: { iso: string }) {
  const days = daysFromToday(iso);
  return (
    <span
      title={formatDate(iso)}
      className={`shrink-0 rounded-full px-2.5 py-1 text-[13px] font-medium whitespace-nowrap ${
        days < 0 ? "bg-due-soft text-due" : "bg-accent-soft text-accent"
      }`}
    >
      {days === 0 ? "Due today" : days < 0 ? `Due ${relativeDay(iso)}` : relativeDay(iso)}
    </span>
  );
}

function PersonRow({
  connection: c,
  meta,
  compact = false,
}: {
  connection: Connection;
  meta?: string;
  compact?: boolean;
}) {
  const role = roleLine(c.job_title, c.company);
  return (
    <Link
      to={`/connections/${c.id}`}
      className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-sunken/70"
    >
      <Avatar first={c.first_name} last={c.last_name} seed={c.id} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{connectionName(c.first_name, c.last_name)}</p>
        {!compact && role && <p className="truncate text-[13px] text-ink-3">{role}</p>}
      </div>
      {meta ? (
        <span className="shrink-0 text-[13px] text-ink-3">{meta}</span>
      ) : (
        <StatusDot status={c.status} />
      )}
    </Link>
  );
}

function MissingInfoCallout({ needsInfo, total }: { needsInfo: number; total: number }) {
  const complete = total - needsInfo;
  const pct = Math.round((complete / total) * 100);
  return (
    <section className="relative overflow-hidden rounded-2xl border border-mark bg-mark-soft px-5 py-5 sm:px-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-lg font-medium">
            <Icon name="highlighter" className="size-[18px] text-mark-ink" />
            Fill in the gaps
          </h2>
          <p className="mt-1 text-sm text-pretty text-ink-2">
            <span className="marked font-medium">{plural(needsInfo, "person", "people")}</span>{" "}
            {needsInfo === 1 ? "is" : "are"} missing a status, date, personal details, LinkedIn or company. A
            few seconds each.
          </p>
          <div className="mt-4 flex items-center gap-3">
            <div
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Profiles complete"
              className="h-1.5 w-40 overflow-hidden rounded-full bg-mark/50"
            >
              <div className="h-full rounded-full bg-mark-ink" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-[13px] tabular-nums text-ink-2">{pct}% complete</span>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link to="/connections?filter=needs-info" className="btn btn-ghost">
            See list
          </Link>
          <Link to="/connections/review" className="btn btn-primary">
            Start
            <Icon name="forward" />
          </Link>
        </div>
      </div>
    </section>
  );
}

const SHAPE: { status: ConnectionStatus; bar: string }[] = [
  { status: "connected", bar: "bg-accent" },
  { status: "pending", bar: "bg-pending" },
  { status: "not_connected", bar: "bg-line-strong" },
  { status: "unknown", bar: "bg-line" },
];

/** One proportional bar instead of a row of stat cards. */
function NetworkShape({ connections }: { connections: Connection[] }) {
  const counts = SHAPE.map((s) => ({
    ...s,
    count: connections.filter((c) => c.status === s.status).length,
  })).filter((s) => s.count > 0);

  return (
    <section aria-labelledby="shape-heading">
      <SectionHeading id="shape-heading">Your network</SectionHeading>
      <p className="font-display text-4xl font-medium tabular-nums">{connections.length}</p>
      <p className="text-sm text-ink-3">{connections.length === 1 ? "person" : "people"}</p>
      <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {counts.map((s) => (
          <div key={s.status} className={s.bar} style={{ flexGrow: s.count }} />
        ))}
      </div>
      <dl className="mt-4 space-y-2 text-sm">
        {counts.map((s) => (
          <div key={s.status} className="flex items-center justify-between gap-3">
            <dt className="flex items-center gap-2 text-ink-2">
              <StatusDot status={s.status} />
              {STATUS_LABELS[s.status]}
            </dt>
            <dd className="font-medium tabular-nums">{s.count}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
