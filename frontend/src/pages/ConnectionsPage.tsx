import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { STATUS_LABELS, StatusBadge, StatusDot } from "../components/StatusBadge";
import { Alert, Avatar, EmptyState, Loading, PageHeader, rise } from "../components/ui";
import {
  connectionName,
  daysFromToday,
  formatDate,
  missingSummary,
  plural,
  relativeDay,
  roleLine,
} from "../lib/utils";
import type { Connection, ConnectionStatus } from "../types";

const FILTERS: (ConnectionStatus | "all")[] = ["all", "connected", "pending", "not_connected", "unknown"];

export function ConnectionsPage() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ConnectionStatus | "all">("all");
  const [pendingDelete, setPendingDelete] = useState<Connection | null>(null);
  const [deleting, setDeleting] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // In the URL so the dashboard can link straight to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const needsInfo = searchParams.get("filter") === "needs-info";
  const needsInfoCount = connections.filter((c) => c.missing_fields.length > 0).length;

  useEffect(() => {
    void (async () => {
      try {
        setConnections(await api.listConnections());
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load connections");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // "/" jumps to search, like most tools people already use.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== "/" || target.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return connections.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (needsInfo && c.missing_fields.length === 0) return false;
      if (!q) return true;
      const haystack = [
        c.first_name,
        c.last_name,
        c.email,
        c.company,
        c.job_title,
        c.notes_summary,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [connections, search, statusFilter, needsInfo]);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteConnection(pendingDelete.id);
      setConnections((prev) => prev.filter((c) => c.id !== pendingDelete.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  if (loading) return <Loading label="Loading people" rows={6} />;

  const countFor = (f: ConnectionStatus | "all") =>
    f === "all" ? connections.length : connections.filter((c) => c.status === f).length;
  const visibleFilters = FILTERS.filter((f) => f !== "unknown" || countFor(f) > 0);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="People"
        title="Everyone you know"
        description={`${plural(connections.length, "person", "people")} in your network.`}
        actions={
          <>
            <Link to="/connections/import" className="btn btn-secondary">
              <Icon name="upload" />
              Import
            </Link>
            <Link to="/connections/new" className="btn btn-primary">
              <Icon name="plus" />
              Add person
            </Link>
          </>
        }
      />

      <div className="space-y-3">
        <label className="relative block" data-tour="people-search">
          <span className="sr-only">Search people</span>
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink-3"
          />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search names, companies, notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
            className="input mt-0 pr-12 pl-10"
          />
          <span className="kbd pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 sm:inline-flex">
            /
          </span>
        </label>

        <div data-tour="people-filters" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          <div role="group" aria-label="Filter by status" className="flex gap-1.5">
            {visibleFilters.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={statusFilter === f}
                onClick={() => setStatusFilter(f)}
                className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors ${
                  statusFilter === f
                    ? "border-ink bg-ink text-paper"
                    : "border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink"
                }`}
              >
                {f !== "all" && <StatusDot status={f} />}
                {f === "all" ? "All" : STATUS_LABELS[f]}
                <span className="tabular-nums opacity-60">{countFor(f)}</span>
              </button>
            ))}
          </div>
          {needsInfoCount > 0 && (
            <button
              type="button"
              aria-pressed={needsInfo}
              onClick={() => setSearchParams(needsInfo ? {} : { filter: "needs-info" })}
              className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors sm:ml-auto ${
                needsInfo
                  ? "border-mark bg-mark text-mark-ink"
                  : "border-mark/80 text-mark-ink hover:bg-mark-soft"
              }`}
            >
              <Icon name="highlighter" className="size-3.5" />
              Needs info
              <span className="tabular-nums opacity-70">{needsInfoCount}</span>
            </button>
          )}
        </div>
      </div>

      {needsInfo && needsInfoCount > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-mark bg-mark-soft px-5 py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-ink-2">
            Showing people with gaps. The walkthrough asks only for what's missing.
          </span>
          <Link to="/connections/review" className="btn btn-primary btn-sm">
            Fill in one at a time
            <Icon name="forward" className="size-3.5" />
          </Link>
        </div>
      )}

      {error && <Alert>{error}</Alert>}

      {filtered.length === 0 ? (
        connections.length === 0 ? (
          <EmptyState
            tour="people-empty"
            icon="people"
            title="No one here yet"
            action={
              <Link to="/connections/new" className="btn btn-primary">
                <Icon name="plus" />
                Add a person
              </Link>
            }
          >
            Add someone you met, or import a spreadsheet of contacts.
          </EmptyState>
        ) : (
          <EmptyState icon="search" title="No matches">
            Nobody fits those filters.{" "}
            <button
              type="button"
              className="link cursor-pointer"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
                setSearchParams({});
              }}
            >
              Clear filters
            </button>
          </EmptyState>
        )
      ) : (
        <div className="card overflow-hidden">
          <div
            aria-hidden="true"
            className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_8.5rem_8.5rem] gap-4 border-b border-line bg-sunken/50 py-2.5 pr-17 pl-5 text-xs font-medium text-ink-3 md:grid"
          >
            <span>Name</span>
            <span>Status</span>
            <span>Follow-up</span>
            <span>Last contact</span>
          </div>
          <ul className="divide-y divide-line">
            {filtered.map((c, i) => (
              <li key={c.id} className="flex animate-rise items-center" style={rise(i)}>
                <ConnectionRow connection={c} />
                <button
                  type="button"
                  onClick={() => setPendingDelete(c)}
                  aria-label={`Delete ${connectionName(c.first_name, c.last_name)}`}
                  title="Delete"
                  className="mr-3 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-sunken hover:text-due"
                >
                  <Icon name="trash" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pendingDelete && (
        <Modal title="Delete this person?" onClose={() => !deleting && setPendingDelete(null)}>
          <p className="text-ink-2">
            {connectionName(pendingDelete.first_name, pendingDelete.last_name)} and all of their
            interactions will be removed. This cannot be undone.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingDelete(null)}
              disabled={deleting}
              className="btn btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              disabled={deleting}
              className="btn btn-danger"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ConnectionRow({ connection: c }: { connection: Connection }) {
  const role = roleLine(c.job_title, c.company);
  const overdue = c.next_followup_at !== null && daysFromToday(c.next_followup_at) <= 0;

  return (
    <Link
      to={`/connections/${c.id}`}
      className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 px-5 py-4 transition-colors hover:bg-sunken/60 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_8.5rem_8.5rem] md:gap-4"
    >
      <div className="contents md:flex md:min-w-0 md:items-center md:gap-4">
        <Avatar first={c.first_name} last={c.last_name} seed={c.id} />
        <div className="min-w-0">
          <p className="truncate font-medium">{connectionName(c.first_name, c.last_name)}</p>
          <p className="truncate text-sm text-ink-3">{role || c.email || " "}</p>
          {c.missing_fields.length > 0 && (
            <p className="mt-1.5 text-xs">
              <span className="marked">Missing {missingSummary(c.missing_fields)}</span>
            </p>
          )}
        </div>
      </div>

      {/* On mobile these sit under the name as one quiet line. */}
      <div className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] md:contents">
        <StatusBadge status={c.status} />
        <span
          title={formatDate(c.next_followup_at)}
          className={`md:text-sm ${overdue ? "font-medium text-due" : "text-ink-2"} ${c.next_followup_at ? "" : "hidden md:inline"}`}
        >
          <span className="md:hidden">Follow up </span>
          {c.next_followup_at ? relativeDay(c.next_followup_at) : <span className="text-ink-3">—</span>}
        </span>
        <span title={formatDate(c.last_contacted_at)} className={`text-ink-3 md:text-sm md:text-ink-2 ${c.last_contacted_at ? "" : "hidden md:inline"}`}>
          <span className="md:hidden">Last contact </span>
          {c.last_contacted_at ? relativeDay(c.last_contacted_at) : "—"}
        </span>
      </div>
    </Link>
  );
}
