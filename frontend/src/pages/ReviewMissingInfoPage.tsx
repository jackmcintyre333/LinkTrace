import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { MissingInfoForm } from "../components/MissingInfoForm";
import { StatusBadge } from "../components/StatusBadge";
import { byReviewPriority, connectionName, missingSummary } from "../lib/utils";
import type { Connection } from "../types";

/** Steps through connections with missing info, one at a time. */
export function ReviewMissingInfoPage() {
  // The order is fixed when the page loads, so saving doesn't reshuffle it.
  const [queue, setQueue] = useState<Connection[]>([]);
  const [saved, setSaved] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const all = await api.listConnections();
        setQueue(all.filter((c) => c.missing_fields.length > 0).sort(byReviewPriority));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load connections");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return <p className="text-slate-500">Loading…</p>;
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{error}</div>
    );
  }

  const current = queue[0];

  // Saving (even partly) finishes a person for this visit; skipping sends
  // them to the back of the line.
  const next = () => {
    setSaved((n) => n + 1);
    setQueue((q) => q.slice(1));
  };
  const skip = () => setQueue((q) => [...q.slice(1), q[0]]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link to="/connections" className="text-sm text-slate-500 hover:text-slate-700">
          ← Back to connections
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Fill in missing info</h1>
        <p className="mt-1 text-slate-500">
          Only what's missing is shown. Fill in what you know and skip the rest; you can come back
          any time.
        </p>
      </div>

      {!current ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-6 py-10 text-center">
          <p className="text-lg font-semibold text-emerald-900">
            {saved > 0 ? "All caught up" : "Nothing is missing"}
          </p>
          <p className="mt-1 text-sm text-emerald-800">
            {saved > 0
              ? `You updated ${saved} connection${saved === 1 ? "" : "s"}.`
              : "Every connection has the info it needs."}
          </p>
          <Link
            to="/connections"
            className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            View connections
          </Link>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-500">
            {queue.length} left{saved > 0 && ` · ${saved} updated`}
          </p>

          <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold text-slate-900">
                    {connectionName(current.first_name, current.last_name)}
                  </h2>
                  <StatusBadge status={current.status} />
                </div>
                <p className="text-sm text-slate-500">
                  {[current.job_title, current.company].filter(Boolean).join(" at ") || "No role on file"}
                </p>
              </div>
              <Link
                to={`/connections/${current.id}`}
                className="text-sm font-medium text-brand-600 hover:text-brand-700"
              >
                Open full profile
              </Link>
            </div>

            {/* What's already known, to help place the person. */}
            {(current.notes_summary || current.linkedin_url || current.email) && (
              <div className="space-y-1 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                {current.notes_summary && (
                  <p className="line-clamp-3 whitespace-pre-wrap">{current.notes_summary}</p>
                )}
                {current.linkedin_url && (
                  <a
                    href={current.linkedin_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-600 hover:underline"
                  >
                    LinkedIn profile
                  </a>
                )}
                {current.email && <p>{current.email}</p>}
              </div>
            )}

            <p className="text-sm font-medium text-amber-800">
              Missing: {missingSummary(current.missing_fields)}
            </p>

            <MissingInfoForm
              key={current.id}
              connection={current}
              submitLabel="Save & next"
              onSaved={next}
              actions={
                <button
                  type="button"
                  onClick={skip}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Skip
                </button>
              }
            />
          </section>
        </>
      )}
    </div>
  );
}
