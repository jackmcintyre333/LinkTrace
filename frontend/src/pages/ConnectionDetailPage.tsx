import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import { ConnectionForm } from "../components/ConnectionForm";
import { InteractionForm } from "../components/InteractionForm";
import { MissingInfoForm } from "../components/MissingInfoForm";
import { StatusBadge } from "../components/StatusBadge";
import {
  connectionName,
  formatDate,
  formatDateTime,
  formatDay,
  missingSummary,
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

  if (loading) {
    return <p className="text-slate-500">Loading connection…</p>;
  }

  if (error && !connection) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
        {error}
      </div>
    );
  }

  if (!connection) return null;

  const missing = connection.missing_fields;
  const saveFlag = async (changes: ConnectionUpdate) => {
    try {
      setConnection(await api.updateConnection(connection.id, changes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            to="/connections"
            className="text-sm text-slate-500 hover:text-slate-700"
          >
            ← Back to connections
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">
              {connectionName(connection.first_name, connection.last_name)}
            </h1>
            <StatusBadge status={connection.status} />
          </div>
          <p className="mt-1 text-slate-500">
            {[connection.job_title, connection.company]
              .filter(Boolean)
              .join(" at ") || "No role on file"}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {editing ? "Cancel edit" : "Edit"}
          </button>
          <button
            type="button"
            onClick={() => void handleDelete()}
            disabled={deleting}
            className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {!editing && missing.length > 0 && (
            <section className="rounded-xl border border-amber-300 bg-amber-50 p-6">
              <h2 className="text-base font-semibold text-amber-900">Missing info</h2>
              <p className="mt-1 text-sm text-amber-800">
                Add {missingSummary(missing)} so you remember who this is and when to follow up.
                Fill in what you know; the rest can wait.
              </p>
              <div className="mt-4">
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
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <ConnectionForm
                initial={connection}
                submitLabel="Save changes"
                onSubmit={async (data) => {
                  const updated = await api.updateConnection(connection.id, data);
                  setConnection(updated);
                  setEditing(false);
                }}
              />
            </div>
          ) : (
            <>
              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-base font-semibold text-slate-900">Contact</h2>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <Detail label="Email" value={connection.email} />
                  <Detail label="Phone" value={connection.phone_number} />
                  <Detail
                    label="LinkedIn"
                    missing={missing.includes("linkedin_url")}
                    value={
                      connection.linkedin_url ? (
                        <a
                          href={connection.linkedin_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-brand-600 hover:underline"
                        >
                          View profile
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
                  <Detail label="How you met" value={connection.source} />
                </dl>
              </section>

              {connection.notes_summary && (
                <section className="rounded-xl border border-slate-200 bg-white p-6">
                  <h2 className="text-base font-semibold text-slate-900">Notes</h2>
                  <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">
                    {connection.notes_summary}
                  </p>
                </section>
              )}
            </>
          )}

          <section>
            <h2 className="mb-4 text-base font-semibold text-slate-900">
              Interaction history
            </h2>
            {interactions.length === 0 ? (
              <p className="text-sm text-slate-500">No interactions logged yet.</p>
            ) : (
              <div className="space-y-3">
                {interactions.map((i) => (
                  <div
                    key={i.id}
                    className="rounded-xl border border-slate-200 bg-white px-5 py-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium capitalize text-slate-900">
                        {i.interaction_type === "status_change"
                          ? i.status_from
                            ? "Status changed"
                            : "Added to network"
                          : i.interaction_type.replace("_", " ")}
                        {i.outreach_method && (
                          <span className="font-normal text-slate-500">
                            {" "}
                            via {i.outreach_method}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-400">
                        {formatDateTime(i.interaction_date)}
                      </p>
                    </div>
                    {i.status_to && (
                      <p className="mt-2 flex items-center gap-2 text-xs">
                        {i.status_from && (
                          <>
                            <StatusBadge status={i.status_from} />
                            <span aria-hidden="true" className="text-slate-400">
                              →
                            </span>
                          </>
                        )}
                        <StatusBadge status={i.status_to} />
                      </p>
                    )}
                    {i.message && (
                      <p className="mt-2 text-sm text-slate-600">{i.message}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">Follow-up</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-slate-500">When you connected</dt>
                <dd
                  className={
                    missing.includes("connected_on")
                      ? "font-medium text-amber-700"
                      : "font-medium text-slate-900"
                  }
                >
                  {missing.includes("connected_on") ? "Missing" : formatDay(connection.connected_on)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Last contacted</dt>
                <dd className="font-medium text-slate-900">
                  {formatDate(connection.last_contacted_at)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Next follow-up</dt>
                <dd className="font-medium text-slate-900">
                  {formatDate(connection.next_followup_at)}
                </dd>
              </div>
            </dl>
          </section>

          <InteractionForm
            onSubmit={async (data) => {
              await api.createInteraction(connection.id, data);
              await load();
            }}
          />
        </div>
      </div>
    </div>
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
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className={`mt-0.5 font-medium ${missing ? "text-amber-700" : "text-slate-900"}`}>
        {value || (missing ? "Missing" : "—")}
      </dd>
    </div>
  );
}

function NotApplicable({ onUndo }: { onUndo: () => void }) {
  return (
    <span className="font-normal text-slate-500">
      Doesn't have one{" "}
      <button type="button" onClick={onUndo} className="text-brand-600 hover:underline">
        Undo
      </button>
    </span>
  );
}
