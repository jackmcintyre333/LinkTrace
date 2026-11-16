import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { connectionName, formatDate, missingSummary } from "../lib/utils";
import type { Connection, ConnectionStatus } from "../types";

export function ConnectionsPage() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ConnectionStatus | "all">("all");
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

  if (loading) {
    return <p className="text-slate-500">Loading connections…</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Connections</h1>
          <p className="mt-1 text-slate-500">
            {connections.length} people in your network
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/connections/import"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Import
          </Link>
          <Link
            to="/connections/new"
            className="inline-flex items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Add connection
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          placeholder="Search by name, company, notes…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as ConnectionStatus | "all")
          }
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="all">All statuses</option>
          <option value="connected">Connected</option>
          <option value="pending">Pending</option>
          <option value="not_connected">Not connected</option>
          <option value="unknown">Unknown</option>
        </select>
        <button
          type="button"
          aria-pressed={needsInfo}
          onClick={() => setSearchParams(needsInfo ? {} : { filter: "needs-info" })}
          className={`rounded-lg border px-3 py-2 text-sm font-medium ${
            needsInfo
              ? "border-amber-400 bg-amber-100 text-amber-900"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          Needs info ({needsInfoCount})
        </button>
      </div>

      {needsInfo && needsInfoCount > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {needsInfoCount} connection{needsInfoCount === 1 ? " is" : "s are"} missing info.
          </span>
          <Link to="/connections/review" className="font-medium text-amber-900 underline">
            Fill it in one at a time →
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          {error}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
          {connections.length === 0
            ? "No connections yet. Add someone to get started."
            : "No connections match your filters."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="hidden px-5 py-3 font-medium md:table-cell">Role</th>
                <th className="hidden px-5 py-3 font-medium sm:table-cell">Status</th>
                <th className="hidden px-5 py-3 font-medium lg:table-cell">Follow-up</th>
                <th className="px-5 py-3 font-medium">Last contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <Link
                      to={`/connections/${c.id}`}
                      className="font-medium text-brand-700 hover:text-brand-800"
                    >
                      {connectionName(c.first_name, c.last_name)}
                    </Link>
                    {c.email && (
                      <p className="text-xs text-slate-400">{c.email}</p>
                    )}
                    {c.missing_fields.length > 0 && (
                      <span
                        className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
                        title={`Missing: ${missingSummary(c.missing_fields)}`}
                      >
                        Needs info: {missingSummary(c.missing_fields)}
                      </span>
                    )}
                  </td>
                  <td className="hidden px-5 py-3 text-slate-600 md:table-cell">
                    {[c.job_title, c.company].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="hidden px-5 py-3 sm:table-cell">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="hidden px-5 py-3 text-slate-600 lg:table-cell">
                    {formatDate(c.next_followup_at)}
                  </td>
                  <td className="px-5 py-3 text-slate-600">
                    {formatDate(c.last_contacted_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
