import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { BillingCard } from "../components/BillingCard";
import { PasswordCard } from "../components/PasswordCard";
import { Icon } from "../components/Icon";
import { Alert, Avatar, PageHeader } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { useOnboarding } from "../onboarding/OnboardingContext";
import type { NotificationSettings, SubscribeResponse } from "../types";

export function SettingsPage() {
  const { user, billingEnabled } = useAuth();
  const tour = useOnboarding();
  const navigate = useNavigate();
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .notificationSettings()
      .then(setSettings)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load settings"));
  }, []);

  const run = async (
    action: () => Promise<NotificationSettings>,
    success: (result: NotificationSettings) => void,
  ) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      setSettings(result);
      success(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const subscribe = () =>
    run(api.subscribeEmailReminders, (result) => {
      const { confirmation_sent, email_notifications_confirmed } = result as SubscribeResponse;
      if (confirmation_sent) setNotice("Confirmation email sent. Click the link in it to finish.");
      else if (email_notifications_confirmed) setNotice("Reminder emails are already on.");
      else setError("This server isn't set up to send email yet, so no confirmation email was sent.");
    });
  const unsubscribe = () =>
    run(api.unsubscribeEmailReminders, () => setNotice("Reminder emails turned off."));

  const pending = settings?.email_notifications_enabled && !settings.email_notifications_confirmed;
  const active = settings?.email_notifications_enabled && settings.email_notifications_confirmed;
  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(" ");

  return (
    <div className="mx-auto max-w-2xl space-y-10">
      <PageHeader eyebrow="Settings" title="Your account" />

      {user && (
        <section className="flex items-center gap-4">
          <Avatar first={user.first_name} last={user.last_name} seed={user.id} size="lg" />
          <div className="min-w-0">
            {displayName && <p className="font-display text-xl font-medium">{displayName}</p>}
            <p className="truncate text-ink-2">{user.email}</p>
          </div>
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="reminders-heading" data-tour="settings-reminders">
        <div className="flex items-start gap-4 p-5 sm:p-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken text-ink-2">
            <Icon name="bell" className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 id="reminders-heading" className="font-display text-lg font-medium">
                Reminder emails
              </h2>
              {settings && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                    active
                      ? "bg-accent-soft text-accent"
                      : pending
                        ? "bg-mark-soft text-mark-ink"
                        : "bg-sunken text-ink-3"
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${active ? "bg-accent" : pending ? "bg-pending" : "bg-ink-3"}`}
                  />
                  {active ? "On" : pending ? "Awaiting confirmation" : "Off"}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm text-pretty text-ink-2">
              An email when it's time to follow up with someone. Only follow-ups that come due after
              you turn this on are sent; anything already overdue stays on your Today page.
            </p>
          </div>
        </div>

        {settings && (
          <div className="flex flex-col gap-4 border-t border-line bg-sunken/40 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="min-w-0 text-sm text-ink-2">
              {active && (
                <>
                  Sending to <strong className="font-medium text-ink">{settings.email}</strong>
                </>
              )}
              {pending && (
                <>
                  Check <strong className="font-medium text-ink">{settings.email}</strong> for a
                  confirmation link.
                </>
              )}
              {!settings.email_notifications_enabled && (
                <>
                  We'll send to <strong className="font-medium text-ink">{settings.email}</strong>{" "}
                  after you confirm.
                </>
              )}
            </p>
            <div className="flex shrink-0 flex-wrap gap-2">
              {!settings.email_notifications_enabled && (
                <button type="button" onClick={subscribe} disabled={busy} className="btn btn-primary">
                  Turn on
                </button>
              )}
              {pending && (
                <button type="button" onClick={subscribe} disabled={busy} className="btn btn-secondary">
                  Resend email
                </button>
              )}
              {settings.email_notifications_enabled && (
                <button type="button" onClick={unsubscribe} disabled={busy} className="btn btn-ghost">
                  {pending ? "Cancel" : "Turn off"}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {user && <PasswordCard hasPassword={user.has_password} />}

      {billingEnabled && user && user.subscription_status !== null && <BillingCard user={user} />}

      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}

      {tour && (
        <section
          className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
          aria-labelledby="tour-heading"
        >
          <div className="min-w-0">
            <h2 id="tour-heading" className="font-display text-lg font-medium">
              Welcome tour
            </h2>
            <p className="mt-1 text-sm text-ink-2">A two-minute walk through LinkTrace, from Today to your first person.</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary shrink-0"
            onClick={() => {
              tour.startTour();
              navigate("/");
            }}
          >
            Replay welcome tour
          </button>
        </section>
      )}
    </div>
  );
}
