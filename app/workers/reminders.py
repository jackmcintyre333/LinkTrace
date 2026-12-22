"""Reminder email worker.

Postgres is the schedule: a reminder is due when its connection's
``next_followup_at`` has passed. Nothing is kept in memory, so the worker can
be killed at any time, and the next run picks up every reminder that came due
in the meantime, including during a cluster outage.

    python -m app.workers.reminders --once   # one pass, then exit (k8s CronJob, cron)
    python -m app.workers.reminders          # pass every REMINDER_WORKER_INTERVAL_SECONDS

Each pass:

1. Enqueue: write a ``reminder_notifications`` row for every due follow-up
   whose owner has confirmed reminder emails. The unique
   ``(connection_id, followup_at)`` key makes this idempotent.
2. Send: claim unsent rows one at a time (``FOR UPDATE SKIP LOCKED`` on
   Postgres, so overlapping runs never double-send), email them, and record
   the outcome.
"""

import argparse
import logging
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Session, sessionmaker

from app import analytics
from app.config import settings
from app.db.session import build_session_factory, create_engine_for_url
from app.models.connection import Connection
from app.models.enums import NotificationStatus
from app.models.reminder_notification import ReminderNotification
from app.models.user import User
from app.services.email import EmailSendError, email_configured, render_reminder_email, send_email
from app.services.notification_prefs import is_subscribed, unsubscribe_token

logger = logging.getLogger(__name__)


@dataclass
class RunResult:
    enqueued: int = 0
    sent: int = 0
    failed: int = 0
    skipped: int = 0
    deferred: int = 0


def _utc(dt: datetime) -> datetime:
    # SQLite hands back naive datetimes; everything stored is UTC.
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def enqueue_due(db: Session, now: datetime) -> int:
    """Create a pending notification for each newly due follow-up."""
    already_queued = and_(
        ReminderNotification.connection_id == Connection.id,
        ReminderNotification.followup_at == Connection.next_followup_at,
    )
    due = db.execute(
        select(Connection.id, Connection.user_id, Connection.next_followup_at)
        .join(User, User.id == Connection.user_id)
        .outerjoin(ReminderNotification, already_queued)
        .where(
            Connection.deleted_at.is_(None),
            Connection.next_followup_at.is_not(None),
            Connection.next_followup_at <= now,
            User.email_notifications_enabled.is_(True),
            User.email_notifications_confirmed_at.is_not(None),
            # Only follow-ups that come due after the user opted in. Someone
            # subscribing with a backlog of overdue follow-ups should not get
            # one email per backlog item; the dashboard already lists those.
            Connection.next_followup_at >= User.email_notifications_confirmed_at,
            ReminderNotification.id.is_(None),
        )
    ).all()
    if not due:
        return 0

    dialect = postgresql if db.get_bind().dialect.name == "postgresql" else sqlite
    stmt = (
        dialect.insert(ReminderNotification)
        .values(
            [
                {
                    "id": uuid.uuid4(),
                    "connection_id": connection_id,
                    "user_id": user_id,
                    "followup_at": followup_at,
                    "status": NotificationStatus.PENDING.value,
                    "attempts": 0,
                }
                for connection_id, user_id, followup_at in due
            ]
        )
        # A concurrent run may have queued the same follow-up a moment ago.
        .on_conflict_do_nothing(index_elements=["connection_id", "followup_at"])
        .returning(ReminderNotification.id)
    )
    inserted = len(db.execute(stmt).all())
    db.commit()
    return inserted


def _claim_next(db: Session, seen: set[uuid.UUID]) -> ReminderNotification | None:
    stmt = (
        select(ReminderNotification)
        .where(
            or_(
                ReminderNotification.status == NotificationStatus.PENDING.value,
                and_(
                    ReminderNotification.status == NotificationStatus.FAILED.value,
                    ReminderNotification.attempts < settings.reminder_max_attempts,
                ),
            )
        )
        .order_by(ReminderNotification.created_at)
        .limit(1)
    )
    # A failure is retried on the next run, not straight away in this one.
    if seen:
        stmt = stmt.where(ReminderNotification.id.not_in(seen))
    if db.get_bind().dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)
    return db.scalar(stmt)


def _sent_today(db: Session, user_id: uuid.UUID, now: datetime) -> int:
    return db.scalar(
        select(func.count())
        .select_from(ReminderNotification)
        .where(
            ReminderNotification.user_id == user_id,
            ReminderNotification.status == NotificationStatus.SENT.value,
            ReminderNotification.sent_at > now - timedelta(days=1),
        )
    )


def _deliver(db: Session, row: ReminderNotification, now: datetime) -> NotificationStatus | None:
    """Send one reminder. None means deferred: the user hit the daily cap."""
    connection = db.get(Connection, row.connection_id)
    user = db.get(User, row.user_id)
    still_due = (
        connection is not None
        and connection.deleted_at is None
        and connection.next_followup_at is not None
        and _utc(connection.next_followup_at) == _utc(row.followup_at)
    )
    if not still_due or user is None or not is_subscribed(user):
        row.status = NotificationStatus.SKIPPED.value
        return NotificationStatus.SKIPPED

    # One user importing hundreds of overdue rows must not spend the shared
    # email quota that other users' reminders depend on. Leave the row
    # pending; a later run sends it once the window has room.
    if _sent_today(db, user.id, now) >= settings.reminder_max_per_user_per_day:
        return None

    row.attempts += 1
    try:
        message = render_reminder_email(user, connection, unsubscribe_token(user))
        row.provider_message_id = send_email(user.email, message, idempotency_key=str(row.id))
    except EmailSendError as exc:
        row.status = NotificationStatus.FAILED.value
        row.last_error = str(exc)[:2000]
        logger.warning("Reminder %s failed (attempt %d): %s", row.id, row.attempts, exc)
        return NotificationStatus.FAILED

    row.status = NotificationStatus.SENT.value
    row.sent_at = now
    row.last_error = None
    analytics.emit("reminder_sent", user_id=row.user_id)
    return NotificationStatus.SENT


def send_pending(db: Session, now: datetime) -> RunResult:
    result = RunResult()
    seen: set[uuid.UUID] = set()
    while (row := _claim_next(db, seen)) is not None:
        seen.add(row.id)
        outcome = _deliver(db, row, now)
        # Commit per email: a crash mid-run loses at most the one in flight,
        # and Resend's idempotency key covers that one.
        db.commit()
        if outcome is None:
            result.deferred += 1
        elif outcome is NotificationStatus.SENT:
            result.sent += 1
        elif outcome is NotificationStatus.FAILED:
            result.failed += 1
        else:
            result.skipped += 1
    return result


def run_once(session_factory: sessionmaker, now: datetime | None = None) -> RunResult:
    now = _utc(now or datetime.now(UTC))
    with session_factory() as db:
        enqueued = enqueue_due(db, now)
        if email_configured():
            result = send_pending(db, now)
        else:
            # Leave them pending rather than marking logged-only emails "sent":
            # once RESEND_API_KEY is set, the next run delivers them.
            logger.warning("RESEND_API_KEY not set: reminders stay queued and are not sent")
            result = RunResult()
    result.enqueued = enqueued
    logger.info(
        "Reminder run: enqueued=%d sent=%d failed=%d skipped=%d deferred=%d",
        result.enqueued,
        result.sent,
        result.failed,
        result.skipped,
        result.deferred,
    )
    return result


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Send due follow-up reminder emails.")
    parser.add_argument("--once", action="store_true", help="Run one pass and exit.")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    session_factory = build_session_factory(create_engine_for_url())

    if args.once:
        run_once(session_factory)
        return

    while True:
        try:
            run_once(session_factory)
        except Exception:
            # Keep the loop alive through a database blip; the next pass retries.
            logger.exception("Reminder run failed")
        time.sleep(settings.reminder_worker_interval_seconds)


if __name__ == "__main__":
    main()
