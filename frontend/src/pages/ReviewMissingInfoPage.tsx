import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { MissingInfoForm } from "../components/MissingInfoForm";
import { StatusBadge } from "../components/StatusBadge";
import { Alert, Avatar, Loading, PageHeader } from "../components/ui";
import { byReviewPriority, connectionName, plural, roleLine } from "../lib/utils";
import type { Connection } from "../types";

/** Steps through connections with missing info, one at a time. */
export function ReviewMissingInfoPage() {
  // The order is fixed when the page loads, so saving doesn't reshuffle it.
  const [queue, setQueue] = useState<Connection[]>([]);
  const [order, setOrder] = useState<string[]>([]);
  const [saved, setSaved] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const all = await api.listConnections();
        const incomplete = all.filter((c) => c.missing_fields.length > 0).sort(byReviewPriority);
        setQueue(incomplete);
        setOrder(incomplete.map((c) => c.id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load connections");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <Loading label="Loading walkthrough" rows={1} />;
  if (error) return <Alert>{error}</Alert>;

  const current = queue[0];

  // Saving (even partly) finishes a person for this visit; skipping sends
  // them to the back of the line.
  const next = () => {
    setSaved((n) => n + 1);
    setQueue((q) => q.slice(1));
  };
  const skip = () => setQueue((q) => [...q.slice(1), q[0]]);

  const total = order.length;
  const done = total - queue.length;
  // The counter follows the person's place in the original order, so skipping advances it.
  const position = current ? order.indexOf(current.id) + 1 : total;
  const pct = total ? Math.round((done / total) * 100) : 100;

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <PageHeader
        back={{ to: "/connections", label: "People" }}
        title="Fill in the gaps"
        description="Only what's missing is asked. Fill in what you know, skip the rest, and come back any time."
      />

      {!current ? (
        <div className="card animate-rise px-6 py-12 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
            <Icon name="check" className="size-6" />
          </span>
          <p className="mt-5 font-display text-2xl font-medium">
            {saved > 0 ? "All caught up" : "Nothing is missing"}
          </p>
          <p className="mt-1.5 text-ink-2">
            {saved > 0
              ? `You filled in ${plural(saved, "profile")}. Nicely done.`
              : "Every person has what they need."}
          </p>
          <Link to="/connections" className="btn btn-primary mt-6">
            Back to people
          </Link>
        </div>
      ) : (
        <>
          <div>
            <div className="mb-2 flex items-baseline justify-between text-sm">
              <span className="font-medium">
                {position} <span className="font-normal text-ink-3">of {total}</span>
              </span>
              {saved > 0 && <span className="text-ink-3">{saved} saved</span>}
            </div>
            <div
              role="progressbar"
              aria-label="Walkthrough progress"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1 overflow-hidden rounded-full bg-line"
            >
              <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
          </div>

          {/* Keyed so each person slides in fresh. */}
          <section key={current.id} className="card animate-rise overflow-hidden">
            <div className="flex items-start gap-4 border-b border-line p-5 sm:p-6">
              <Avatar first={current.first_name} last={current.last_name} seed={current.id} size="lg" />
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="font-display text-2xl leading-tight font-medium">
                  {connectionName(current.first_name, current.last_name)}
                </h2>
                <p className="text-sm text-ink-2">
                  {roleLine(current.job_title, current.company) || "No role on file"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <StatusBadge status={current.status} />
                  <Link to={`/connections/${current.id}`} className="link text-[13px]">
                    Full profile
                  </Link>
                </div>
              </div>
            </div>

            {/* What's already known, to help place the person. */}
            {(current.notes_summary || current.linkedin_url || current.email) && (
              <div className="space-y-1.5 border-b border-line bg-sunken/50 px-5 py-4 text-sm text-ink-2 sm:px-6">
                {current.notes_summary && (
                  <p className="line-clamp-3 whitespace-pre-wrap">{current.notes_summary}</p>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                  {current.linkedin_url && (
                    <a
                      href={current.linkedin_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 hover:text-accent"
                    >
                      <Icon name="linkedin" className="size-3.5" />
                      LinkedIn
                    </a>
                  )}
                  {current.email && (
                    <span className="inline-flex items-center gap-1.5">
                      <Icon name="mail" className="size-3.5" />
                      {current.email}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="p-5 sm:p-6">
              <MissingInfoForm
                key={current.id}
                connection={current}
                submitLabel="Save & next"
                onSaved={next}
                actions={
                  <button type="button" onClick={skip} className="btn btn-ghost">
                    Skip for now
                  </button>
                }
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
