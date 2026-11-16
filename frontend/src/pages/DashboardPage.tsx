import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { connectionName, formatDate } from "../lib/utils";
import type { Connection, ReminderItem } from "../types";

export function DashboardPage() {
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

  if (loading) {
    return <p className="text-slate-500">Loading dashboard…</p>;
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
        {error}
      </div>
    );
  }

  const connected = connections.filter((c) => c.status === "connected").length;
  const pending = connections.filter((c) => c.status === "pending").length;
  const notConnected = connections.filter((c) => c.status === "not_connected").length;
  const unknown = connections.filter((c) => c.status === "unknown").length;
  const needsInfo = connections.filter((c) => c.missing_fields.length > 0).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="mt-1 text-slate-500">
            Overview of your network and follow-up reminders
          </p>
        </div>
        <Link
          to="/connections/new"
          className="inline-flex items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Add connection
        </Link>
      </div>

      <div className={`grid gap-4 ${unknown > 0 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}>
        <StatCard label="Total" value={connections.length} />
        <StatCard label="Connected" value={connected} color="text-emerald-600" />
        <StatCard label="Pending" value={pending} color="text-amber-600" />
        <StatCard label="Not connected" value={notConnected} />
        {unknown > 0 && <StatCard label="Unknown" value={unknown} color="text-slate-500" />}
      </div>

      {needsInfo > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold text-amber-900">
              {needsInfo} connection{needsInfo === 1 ? " is" : "s are"} missing info
            </p>
            <p className="text-sm text-amber-800">
              Status, when you connected, notes, LinkedIn or company. It takes a few seconds each.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              to="/connections?filter=needs-info"
              className="rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
            >
              See list
            </Link>
            <Link
              to="/connections/review"
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              Fill in missing info
            </Link>
          </div>
        </div>
      )}

      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">
            Follow-up reminders
          </h2>
          <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">
            {reminders.length} due
          </span>
        </div>

        {reminders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-500">
            No follow-ups due right now. Mark connections as connected to schedule
            6-month reminders.
          </div>
        ) : (
          <div className="space-y-3">
            {reminders.map((r) => (
              <Link
                key={r.connection_id}
                to={`/connections/${r.connection_id}`}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-4 transition hover:border-brand-300 hover:shadow-sm"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {connectionName(r.first_name, r.last_name)}
                  </p>
                  {r.notes_summary && (
                    <p className="mt-0.5 line-clamp-1 text-sm text-slate-500">
                      {r.notes_summary}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-red-600">
                    Due {formatDate(r.next_followup_at)}
                  </p>
                  {r.linkedin_url && (
                    <p className="mt-0.5 text-xs text-slate-400">LinkedIn on file</p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-4 text-lg font-semibold text-slate-900">
          Recently updated
        </h2>
        {connections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
            <p className="text-sm text-slate-500">No connections yet.</p>
            <Link
              to="/connections/new"
              className="mt-2 inline-block text-sm font-medium text-brand-600 hover:text-brand-700"
            >
              Add your first connection →
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            {connections.slice(0, 5).map((c) => (
              <Link
                key={c.id}
                to={`/connections/${c.id}`}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3 transition hover:border-brand-300"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {connectionName(c.first_name, c.last_name)}
                  </p>
                  <p className="text-sm text-slate-500">
                    {[c.job_title, c.company].filter(Boolean).join(" at ") || "—"}
                  </p>
                </div>
                <StatusBadge status={c.status} />
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({
  label,
  value,
  color = "text-slate-900",
}: {
  label: string;
  value: number;
  color?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${color}`}>{value}</p>
    </div>
  );
}
