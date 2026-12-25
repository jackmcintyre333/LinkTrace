import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { ConnectionForm } from "../components/ConnectionForm";
import { FollowUpCard } from "../components/FollowUpCard";
import { Icon, type IconName } from "../components/Icon";
import { InteractionDetail } from "../components/InteractionDetail";
import { InteractionForm } from "../components/InteractionForm";
import { MessageDrafter } from "../components/MessageDrafter";
import { MissingInfoForm } from "../components/MissingInfoForm";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { chronological, isSystemEntry, prefersReducedMotion, Timeline, useIsSmallScreen } from "../components/Timeline";
import { Alert, Avatar, Loading } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { localDay } from "../lib/followup";
import { connectionName, roleLine } from "../lib/utils";
import type { Connection, ConnectionUpdate, Interaction } from "../types";

export function ConnectionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [connection, setConnection] = useState<Connection | null>(null);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [editing, setEditing] = useState(false);
  // The gaps form's Connected choice asks for the first interaction itself.
  const [gapsConnecting, setGapsConnecting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const logRef = useRef<HTMLElement>(null);
  const gapsRef = useRef<HTMLElement>(null);
  const small = useIsSmallScreen();

  const load = useCallback(async (): Promise<Interaction[] | undefined> => {
    if (!id) return;
    try {
      const [conn, ints] = await Promise.all([
        api.getConnection(id),
        api.listInteractions(id),
      ]);
      setConnection(conn);
      setInteractions(ints);
      setError(null);
      return ints;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load connection");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const history = useMemo(() => chronological(interactions), [interactions]);
  // Selection lives in the URL (?interaction=<id>); default is the newest item.
  const requested = searchParams.get("interaction");
  const selected = history.find((i) => i.id === requested) ?? history[history.length - 1] ?? null;
  // Newest logged (non-system) interaction's local day: older logs leave the follow-up alone.
  const latestLogged = [...history].reverse().find((i) => !isSystemEntry(i));
  const latestInteractionDay = latestLogged ? localDay(new Date(latestLogged.interaction_date)) : undefined;

  const select = (interactionId: string | null) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (interactionId) params.set("interaction", interactionId);
        else params.delete("interaction");
        return params;
      },
      { replace: true },
    );

  // After a save that may have logged a first interaction: reload, and select it if one was created.
  const reloadSelectingNew = async () => {
    const before = new Set(interactions.map((i) => i.id));
    const ints = await load();
    const created = chronological(ints ?? []).filter((i) => !isSystemEntry(i) && !before.has(i.id)).pop();
    if (created) select(created.id);
  };

  // While the gaps box asks for the first interaction, "+ Log" leads there instead.
  const focusLogForm = () => {
    const section = gapsConnecting
      ? gapsRef.current?.querySelector<HTMLElement>("[data-first-interaction]")
      : logRef.current;
    if (!section) return;
    section.scrollIntoView?.({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    // The type chooser comes first; focus its checked radio so arrow keys work at once.
    const target =
      section.querySelector<HTMLElement>("input:checked") ??
      section.querySelector<HTMLElement>("input, textarea, select");
    target?.focus({ preventScroll: true });
  };

  const handleDelete = async () => {
    if (!id) return;
    setDeleting(true);
    try {
      await api.deleteConnection(id);
      navigate("/connections");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  if (loading) return <Loading label="Loading person" rows={3} />;

  if (error && !connection) return <Alert>{error}</Alert>;

  if (!connection) return null;

  const missing = connection.missing_fields;
  const name = connectionName(connection.first_name, connection.last_name);
  const role = roleLine(connection.job_title, connection.company);
  const connected = connection.status === "connected";
  const firstName = connection.first_name || "this person";
  const saveFlag = async (changes: ConnectionUpdate) => {
    try {
      setConnection(await api.updateConnection(connection.id, changes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  };

  // Below sm this sits right under the header; otherwise it heads the right column.
  const followUp = connected ? (
    <FollowUpCard connection={connection} onUpdated={setConnection} />
  ) : (
    <p className="rounded-2xl border border-accent/30 bg-accent-soft p-5 font-display text-lg leading-snug font-medium text-balance">
      Log an interaction to connect with {firstName} and schedule a follow-up
    </p>
  );
  // While editing (or connecting through the gaps form), that form owns status and the
  // first interaction: one place on screen asks for it.
  const showLogForm = !editing && !gapsConnecting;
  const showFollowUp = connected || showLogForm;
  const logForm = showLogForm && (
    <section ref={logRef} id="log-interaction" className="card scroll-mt-6 p-5" aria-labelledby="log-heading">
      <h2 id="log-heading" className="mb-5 font-display text-lg font-medium">
        Log an interaction
      </h2>
      <InteractionForm
        personFirstName={connection.first_name ?? undefined}
        willConnect={!connected}
        latestInteractionDay={latestInteractionDay}
        currentFollowup={connection.next_followup_at}
        onSubmit={async (data) => {
          const created = await api.createInteraction(connection.id, data);
          await load();
          select(created.id); // show what was just logged, even if backdated
        }}
      />
    </section>
  );
  const gapsBox = !editing && missing.length > 0 && (
    <section ref={gapsRef} aria-labelledby="gaps-heading" className="rounded-2xl border border-mark bg-mark-soft p-5 sm:p-6">
      <h2 id="gaps-heading" className="flex items-center gap-2 font-display text-lg font-medium">
        <Icon name="highlighter" className="size-[18px] text-mark-ink" />
        A few gaps
      </h2>
      <p className="mt-1 text-sm text-pretty text-ink-2">
        So you remember who this is and when to follow up. Fill in what you know; the rest
        can wait.
      </p>
      <div className="mt-5">
        <MissingInfoForm
          key={connection.updated_at}
          connection={connection}
          submitLabel="Save"
          onBecomingConnectedChange={setGapsConnecting}
          // Reload history too: choosing a status records a change.
          onSaved={() => void reloadSelectingNew()}
        />
      </div>
    </section>
  );
  // On phones, someone not yet connected gets the prompt and the form it points to together, up top.
  const logFormOnTop = small && !connected;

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

          <div className="flex shrink-0 gap-1.5">
            <button type="button" onClick={() => setEditing(true)} className="btn btn-secondary">
              <Icon name="edit" className="size-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={deleting}
              className="btn btn-danger"
              aria-label="Delete connection"
            >
              <Icon name="trash" className="size-3.5" />
              <span className="sm:sr-only">{deleting ? "Deleting…" : "Delete"}</span>
            </button>
          </div>
        </div>

        {confirmingDelete && (
          <ConfirmModal
            title="Delete this person?"
            busy={deleting}
            onConfirm={() => void handleDelete()}
            onCancel={() => setConfirmingDelete(false)}
          >
            {name} and all of their interactions will be removed. This cannot be undone.
          </ConfirmModal>
        )}
      </header>

      {/* On phones the gaps come first, so status is settled before logging. */}
      {small && gapsBox}
      {small && showFollowUp && followUp}
      {logFormOnTop && logForm}

      {error && <Alert>{error}</Alert>}

      <section aria-labelledby="timeline-heading" className="space-y-4">
        <h2 id="timeline-heading" className="eyebrow">
          Timeline
        </h2>
        <Timeline
          interactions={history}
          selectedId={selected?.id ?? null}
          onSelect={select}
          onLog={focusLogForm}
        />
        {selected && (
          <InteractionDetail
            key={selected.id}
            interaction={selected}
            onSaved={async () => {
              select(selected.id); // keep the edited entry selected even if it's no longer newest
              await load();
            }}
            onDeleted={async () => {
              select(null); // fall back to the newest
              await load();
            }}
          />
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-[1fr_19rem] lg:gap-12">
        <div className="min-w-0 space-y-10">
          {!small && gapsBox}

          {editing && (
            <Modal title="Edit details" onClose={() => setEditing(false)}>
              <ConnectionForm
                initial={connection}
                submitLabel="Save changes"
                onCancel={() => setEditing(false)}
                onSubmit={async (data) => {
                  const updated = await api.updateConnection(connection.id, data);
                  setConnection(updated);
                  setEditing(false);
                  // A status change (or first interaction) adds history.
                  await reloadSelectingNew();
                }}
              />
            </Modal>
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
                {/* Free text runs the full width and wraps down the page. */}
                <div className="min-w-0 px-5 py-3.5 sm:col-span-2 sm:border-t sm:border-line">
                  <dt className="text-[13px] text-ink-3">
                    General personal details
                    <span className="ml-1.5 text-ink-3/80">· Save details about the person</span>
                  </dt>
                  <dd className="mt-1 text-sm leading-relaxed whitespace-pre-wrap">
                    {connection.notes_summary ? (
                      connection.notes_summary
                    ) : missing.includes("notes_summary") ? (
                      <span className="marked font-medium">Missing</span>
                    ) : (
                      <span className="text-ink-3">
                        Nothing yet.{" "}
                        <button type="button" onClick={() => setEditing(true)} className="link cursor-pointer">
                          Add details
                        </button>
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
            </section>

          <MessageDrafter
            connection={connection}
            senderName={[user?.first_name, user?.last_name].filter(Boolean).join(" ") || null}
          />
        </div>

        <aside className="space-y-6 lg:sticky lg:top-10 lg:self-start">
          {!small && showFollowUp && followUp}

          {!logFormOnTop && logForm}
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
