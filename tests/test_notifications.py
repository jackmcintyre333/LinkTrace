import json
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse
from uuid import UUID

import pytest
from sqlalchemy import select

from app.api import deps
from app.auth.jwt import create_purpose_token
from app.models.connection import Connection
from app.models.reminder_notification import ReminderNotification
from app.models.user import User
from app.services import email as email_service
from app.services.email import EmailSendError
from app.workers import reminders as worker


class Outbox(list):
    """Captured emails. Set ``fail = True`` to simulate a provider outage."""

    fail = False


@pytest.fixture
def outbox(monkeypatch):
    sent = Outbox()

    def fake_send(to, message, idempotency_key=None):
        if sent.fail:
            raise EmailSendError("provider down")
        sent.append((to, message, idempotency_key))
        return f"msg-{len(sent)}"

    for module in ("app.services.notification_prefs", "app.workers.reminders"):
        monkeypatch.setattr(f"{module}.send_email", fake_send)
    monkeypatch.setattr(email_service.settings, "resend_api_key", "test-key")
    return sent


@pytest.fixture
def session_factory(client):
    return deps._session_factory


def _token_from(message: email_service.EmailMessage) -> str:
    url = next(word for word in message.text.split() if "token=" in word)
    return parse_qs(urlparse(url).query)["token"][0]


def _subscribe_and_confirm(client, auth_headers, outbox) -> None:
    client.post("/notifications/email/subscribe", headers=auth_headers)
    token = _token_from(outbox[-1][1])
    assert client.post("/notifications/email/confirm", json={"token": token}).status_code == 200
    outbox.clear()


def _backdate_confirmation(session_factory, when: datetime) -> None:
    with session_factory() as db:
        user = db.scalar(select(User).where(User.email == "user@example.com"))
        user.email_notifications_confirmed_at = when
        db.commit()


def _due_connection(client, auth_headers, due_at: datetime, **fields) -> str:
    created = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Ada", "last_name": "Lovelace", "status": "connected", **fields},
    )
    connection_id = created.json()["id"]
    # Past dates are rejected by the API, so write the due date directly.
    with deps._session_factory() as db:
        db.get(Connection, UUID(connection_id)).next_followup_at = due_at
        db.commit()
    return connection_id


def test_double_opt_in_flow(client, auth_headers, outbox):
    settings = client.get("/notifications/settings", headers=auth_headers).json()
    assert settings["email_notifications_enabled"] is False

    response = client.post("/notifications/email/subscribe", headers=auth_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["confirmation_sent"] is True
    assert body["email_notifications_enabled"] is True
    assert body["email_notifications_confirmed"] is False
    assert outbox[-1][0] == "user@example.com"

    token = _token_from(outbox[-1][1])
    confirmed = client.post("/notifications/email/confirm", json={"token": token})
    assert confirmed.status_code == 200
    assert confirmed.json()["email_notifications_confirmed"] is True

    # Subscribing again once confirmed sends nothing new.
    again = client.post("/notifications/email/subscribe", headers=auth_headers).json()
    assert again["confirmation_sent"] is False


def test_subscribe_without_api_key_reports_not_sent(client, auth_headers, monkeypatch):
    monkeypatch.setattr(email_service.settings, "resend_api_key", None)
    body = client.post("/notifications/email/subscribe", headers=auth_headers).json()
    assert body["confirmation_sent"] is False
    assert body["email_notifications_confirmed"] is False


def test_subscribe_provider_error_returns_502(client, auth_headers, outbox):
    outbox.fail = True
    response = client.post("/notifications/email/subscribe", headers=auth_headers)
    assert response.status_code == 502
    assert "confirmation email" in response.json()["detail"]


def test_worker_without_api_key_keeps_reminders_queued(client, auth_headers, outbox, session_factory, monkeypatch):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))

    monkeypatch.setattr(email_service.settings, "resend_api_key", None)
    result = worker.run_once(session_factory)
    assert (result.enqueued, result.sent) == (1, 0)
    assert outbox == []

    # Once the key is configured, the queued reminder goes out.
    monkeypatch.setattr(email_service.settings, "resend_api_key", "test-key")
    assert worker.run_once(session_factory).sent == 1
    assert len(outbox) == 1


def test_confirm_rejects_bad_tokens(client, auth_headers, outbox):
    client.post("/notifications/email/subscribe", headers=auth_headers)
    user_id = client.get("/auth/me", headers=auth_headers).json()["id"]
    expired = create_purpose_token(UUID(user_id), "email_confirm", timedelta(seconds=-1))
    wrong_purpose = create_purpose_token(UUID(user_id), "unsubscribe")
    login_token = auth_headers["Authorization"].removeprefix("Bearer ")
    for token in ("garbage", expired, wrong_purpose, login_token):
        assert client.post("/notifications/email/confirm", json={"token": token}).status_code == 400


def test_email_link_tokens_cannot_log_in(client, auth_headers, outbox):
    client.post("/notifications/email/subscribe", headers=auth_headers)
    token = _token_from(outbox[-1][1])
    response = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_confirm_link_does_not_resubscribe_after_unsubscribe(client, auth_headers, outbox):
    client.post("/notifications/email/subscribe", headers=auth_headers)
    token = _token_from(outbox[-1][1])
    client.post("/notifications/email/unsubscribe", headers=auth_headers)
    assert client.post("/notifications/email/confirm", json={"token": token}).status_code == 400


def test_worker_sends_due_reminder_exactly_once(client, auth_headers, outbox, session_factory):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))

    first = worker.run_once(session_factory)
    assert (first.enqueued, first.sent) == (1, 1)
    assert len(outbox) == 1
    to, message, idempotency_key = outbox[0]
    assert to == "user@example.com"
    assert "Ada Lovelace" in message.subject
    assert "/notifications/unsubscribe?token=" in message.text
    assert idempotency_key

    second = worker.run_once(session_factory)
    assert (second.enqueued, second.sent) == (0, 0)
    assert len(outbox) == 1


def test_worker_ignores_unconfirmed_users(client, auth_headers, outbox, session_factory):
    client.post("/notifications/email/subscribe", headers=auth_headers)  # never confirmed
    outbox.clear()
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))

    assert worker.run_once(session_factory).sent == 0
    assert outbox == []


def test_worker_ignores_users_who_never_subscribed(client, auth_headers, outbox, session_factory):
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))
    assert worker.run_once(session_factory).sent == 0


def test_worker_skips_backlog_from_before_opt_in(client, auth_headers, outbox, session_factory):
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(days=10))
    _subscribe_and_confirm(client, auth_headers, outbox)

    assert worker.run_once(session_factory).enqueued == 0
    assert outbox == []


def test_reminder_not_yet_due_waits(client, auth_headers, outbox, session_factory):
    _subscribe_and_confirm(client, auth_headers, outbox)
    due_at = datetime.now(UTC) + timedelta(days=180)
    _due_connection(client, auth_headers, due_at)

    assert worker.run_once(session_factory).sent == 0
    # Simulate the worker waking up after the follow-up date, e.g. the first
    # run after the cluster came back.
    later = worker.run_once(session_factory, now=due_at + timedelta(days=3))
    assert later.sent == 1


def test_rescheduled_followup_gets_new_reminder(client, auth_headers, outbox, session_factory):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    connection_id = _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))
    worker.run_once(session_factory)
    assert len(outbox) == 1

    next_due = datetime.now(UTC) + timedelta(days=180)
    client.put(
        f"/connections/{connection_id}",
        headers=auth_headers,
        json={"next_followup_at": next_due.isoformat()},
    )
    assert worker.run_once(session_factory).sent == 0

    later = next_due + timedelta(minutes=1)
    assert worker.run_once(session_factory, now=later).sent == 1
    assert len(outbox) == 2


def test_queued_reminder_skipped_when_connection_deleted(client, auth_headers, outbox, session_factory):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    connection_id = _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))

    with session_factory() as db:
        worker.enqueue_due(db, datetime.now(UTC))
    client.delete(f"/connections/{connection_id}", headers=auth_headers)

    result = worker.run_once(session_factory)
    assert (result.sent, result.skipped) == (0, 1)
    assert outbox == []


def test_failed_send_retries_until_max_attempts(client, auth_headers, outbox, session_factory, monkeypatch):
    monkeypatch.setattr(worker.settings, "reminder_max_attempts", 2)
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))

    outbox.fail = True
    assert worker.run_once(session_factory).failed == 1
    assert worker.run_once(session_factory).failed == 1
    assert worker.run_once(session_factory).failed == 0  # gave up

    with session_factory() as db:
        row = db.scalar(select(ReminderNotification))
        assert (row.status, row.attempts) == ("failed", 2)
        assert "provider down" in row.last_error


def test_failed_send_succeeds_on_retry(client, auth_headers, outbox, session_factory):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))

    outbox.fail = True
    worker.run_once(session_factory)
    outbox.fail = False
    assert worker.run_once(session_factory).sent == 1


def test_unsubscribe_link_works_without_login(client, auth_headers, outbox, session_factory):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))
    worker.run_once(session_factory)
    token = _token_from(
        email_service.EmailMessage(subject="", html="", text=outbox[0][1].text.split("Stop reminder emails:")[1])
    )

    assert client.post("/notifications/email/unsubscribe-link", json={"token": token}).status_code == 204
    settings = client.get("/notifications/settings", headers=auth_headers).json()
    assert settings["email_notifications_enabled"] is False
    assert client.post("/notifications/email/unsubscribe-link", json={"token": "nope"}).status_code == 400


def test_sent_reminder_emits_business_event(client, auth_headers, outbox, session_factory, capsys):
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1))
    capsys.readouterr()

    worker.run_once(session_factory)

    events = [json.loads(line) for line in capsys.readouterr().out.splitlines() if '"business_event"' in line]
    assert [e["event"] for e in events] == ["reminder_sent"]


def test_worker_caps_reminders_per_user_per_day(client, auth_headers, outbox, session_factory, monkeypatch):
    # Security audit 2026-12-21 (X-1ae767a31a): one user could make the worker
    # send ~1000 emails per import and burn the shared provider quota.
    monkeypatch.setattr(worker.settings, "reminder_max_per_user_per_day", 2)
    _subscribe_and_confirm(client, auth_headers, outbox)
    _backdate_confirmation(session_factory, datetime.now(UTC) - timedelta(days=30))
    for i in range(3):
        _due_connection(client, auth_headers, datetime.now(UTC) - timedelta(hours=1), email=f"ada{i}@example.com")

    first = worker.run_once(session_factory)
    assert (first.enqueued, first.sent, first.deferred) == (3, 2, 1)
    assert len(outbox) == 2

    # Still capped later the same day; the third goes out after the window.
    assert worker.run_once(session_factory).sent == 0
    tomorrow = worker.run_once(session_factory, now=datetime.now(UTC) + timedelta(days=1, minutes=1))
    assert tomorrow.sent == 1
    assert len(outbox) == 3


def test_unsent_email_log_stays_on_one_line(caplog, monkeypatch):
    # Security audit 2026-12-21 (X-f1e285aa24): a first_name with newlines
    # could inject whole JSON log records that alarms and analytics count.
    from app.services.email import EmailMessage, send_email

    monkeypatch.setattr(email_service.settings, "resend_api_key", None)
    forged = 'x\n{"type":"health_check","ok":false}\n'
    with caplog.at_level("WARNING"):
        send_email("a@example.com", EmailMessage(subject="s", text=f"Hi {forged}", html=""))
    assert len(caplog.records) == 1
    assert "\n" not in caplog.records[0].getMessage()
