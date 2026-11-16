import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { NotificationSettings } from "../types";

export function SettingsPage() {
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

  const run = async (action: () => Promise<NotificationSettings>, success: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setSettings(await action());
      setNotice(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const subscribe = () =>
    run(api.subscribeEmailReminders, "Confirmation email sent. Click the link in it to finish.");
  const unsubscribe = () =>
    run(api.unsubscribeEmailReminders, "Reminder emails turned off.");

  const pending = settings?.email_notifications_enabled && !settings.email_notifications_confirmed;
  const active = settings?.email_notifications_enabled && settings.email_notifications_confirmed;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Settings</h1>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Reminder emails</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-500">
              Get an email when it's time to follow up with a connection. Only follow-ups
              that come due after you turn this on are emailed; anything already overdue
              stays on your dashboard.
            </p>
          </div>
          {settings && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                active
                  ? "bg-green-100 text-green-800"
                  : pending
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-600"
              }`}
            >
              {active ? "On" : pending ? "Awaiting confirmation" : "Off"}
            </span>
          )}
        </div>

        {settings && (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-slate-700">
              {active && (
                <>
                  Reminders are sent to <strong>{settings.email}</strong>.
                </>
              )}
              {pending && (
                <>
                  We sent a confirmation link to <strong>{settings.email}</strong>. Reminders
                  start once you click it.
                </>
              )}
              {!settings.email_notifications_enabled && (
                <>
                  Reminders would be sent to <strong>{settings.email}</strong>. You'll need to
                  confirm by email first.
                </>
              )}
            </p>

            <div className="flex flex-wrap gap-3">
              {!settings.email_notifications_enabled && (
                <button
                  type="button"
                  onClick={subscribe}
                  disabled={busy}
                  className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  Turn on reminder emails
                </button>
              )}
              {pending && (
                <button
                  type="button"
                  onClick={subscribe}
                  disabled={busy}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Resend confirmation email
                </button>
              )}
              {settings.email_notifications_enabled && (
                <button
                  type="button"
                  onClick={unsubscribe}
                  disabled={busy}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {pending ? "Cancel" : "Turn off reminder emails"}
                </button>
              )}
            </div>
          </div>
        )}

        {notice && (
          <div className="mt-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}
      </section>
    </div>
  );
}
