# Analytics events

LinkTrace has no analytics service. The app writes one JSON line to stdout for
each business action, using `app/analytics.py`:

```json
{"type":"business_event","event":"connection_added","ts":"2026-12-14T22:55:05+00:00","user_id":"20ce…","status":"connected"}
```

In production, Fluent Bit ships container stdout to the CloudWatch Logs group
`/linktrace/prod/containers`. The **LinkTrace** CloudWatch dashboard counts
events with Logs Insights queries, defined in `linktrace-infra`. That costs
nothing beyond log ingestion, which stays inside the 5 GB/month free tier.
Website traffic (visits, referrers, countries) comes from Cloudflare Web
Analytics instead.

## Events

| Event | Emitted from | Extra fields |
|---|---|---|
| `user_signed_up` | `POST /auth/register` | `user_id` |
| `user_logged_in` | `POST /auth/login` (success only) | `user_id` |
| `connection_added` | `POST /connections` | `user_id`, `status` |
| `interaction_logged` | `POST /connections/{id}/interactions` | `user_id`, `interaction_type` |
| `spreadsheet_imported` | `POST /connections/import` | `user_id`, `created`, `duplicates`, `failed` |
| `onboarding_completed` | `POST /auth/me/onboarding` with `outcome: "completed"` | `user_id`, `step`, `replay` |
| `onboarding_skipped` | `POST /auth/me/onboarding` with `outcome: "skipped"` | `user_id`, `step`, `replay` |
| `reminder_sent` | reminder worker, after Resend accepts the email | `user_id` |
| `checkout_started` | `POST /billing/checkout` | `user_id`, `founding`, `trial` |
| `trial_started` | Stripe webhook: subscription first seen as `trialing` | `user_id`, `founding` |
| `subscription_activated` | Stripe webhook: status became `active` (first payment after the trial, or a resubscribe) | `user_id`, `founding` |
| `subscription_canceled` | Stripe webhook: status became `canceled` | `user_id` |

Every event also has `type: "business_event"`, `event` and `ts` (UTC, to the
second).

## Rules

- **No personal data.** Never add emails, names, LinkedIn URLs or message text.
  `user_id` is an opaque UUID. `tests/test_analytics.py` checks that the signup
  email never appears.
- **Never break the request.** `emit()` swallows its own errors.
- **Emit after success.** Call `emit()` only once the action has committed, so
  failed or rejected requests are not counted.

## Adding an event

1. Call `analytics.emit("thing_happened", user_id=user_id, …)` at the point
   where the action has succeeded.
2. Add a test in `tests/test_analytics.py`. The `_events(capsys)` helper
   returns the events a request emitted.
3. Add a row to the table above.
4. To chart it, add a widget to the dashboard in
   `linktrace-infra/modules/observability`.

## Querying by hand

CloudWatch → Logs Insights, log group `/linktrace/prod/containers`. Fluent
Bit parses each JSON line, so event fields are queryable directly. The
dashboard queries in `linktrace-infra/modules/observability` are the
maintained versions. A starting point:

```
filter type = "business_event"
| stats count(*) by event, bin(1d)
```

Locally, the events are visible in `docker compose logs api` or
`kubectl -n linktrace logs deploy/api`.
