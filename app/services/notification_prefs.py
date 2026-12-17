from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.jwt import create_purpose_token, decode_purpose_token
from app.config import settings
from app.models.user import User
from app.services.email import render_confirmation_email, send_email

CONFIRM_PURPOSE = "email_confirm"
UNSUBSCRIBE_PURPOSE = "unsubscribe"


def is_subscribed(user: User) -> bool:
    return user.email_notifications_enabled and user.email_notifications_confirmed_at is not None


def unsubscribe_token(user: User) -> str:
    # No expiry: an unsubscribe link in an old email must keep working.
    return create_purpose_token(user.id, UNSUBSCRIBE_PURPOSE)


def subscribe(db: Session, user: User) -> bool:
    """Request reminder emails. Returns True if a confirmation email was sent.

    Already-confirmed users are left alone. Everyone else gets (another)
    confirmation email; nothing is sent to them until they click it. Returns
    False when email isn't configured (the link is only logged), and raises
    EmailSendError when the provider rejects the email.
    """
    if is_subscribed(user):
        return False
    user.email_notifications_enabled = True
    user.email_notifications_confirmed_at = None
    db.commit()
    token = create_purpose_token(user.id, CONFIRM_PURPOSE, timedelta(hours=settings.email_confirm_token_hours))
    return send_email(user.email, render_confirmation_email(user, token)) is not None


def confirm(db: Session, token: str) -> User | None:
    """Confirm via the emailed link. None if the token is bad or the request was withdrawn."""
    user_id = decode_purpose_token(token, CONFIRM_PURPOSE)
    if user_id is None:
        return None
    user = db.scalar(select(User).where(User.id == user_id))
    # An old confirm link must not re-subscribe someone who has since unsubscribed.
    if user is None or not user.email_notifications_enabled:
        return None
    if user.email_notifications_confirmed_at is None:
        user.email_notifications_confirmed_at = datetime.now(UTC)
        db.commit()
    return user


def unsubscribe(db: Session, user: User) -> None:
    user.email_notifications_enabled = False
    user.email_notifications_confirmed_at = None
    db.commit()


def unsubscribe_by_token(db: Session, token: str) -> bool:
    user_id = decode_purpose_token(token, UNSUBSCRIBE_PURPOSE)
    if user_id is None:
        return False
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None:
        return False
    unsubscribe(db, user)
    return True
