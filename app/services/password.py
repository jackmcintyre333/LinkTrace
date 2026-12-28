"""Forgot, reset and change password.

Reset links are stateless signed tokens, like the other email links. To make
them single use without a table, each carries the user's token_version and a
fingerprint of the current password hash. Setting a new password changes the
hash (bcrypt salts every hash) and bumps token_version, so every link issued
before stops working. A logout also bumps token_version, which voids unused
links too.
"""

import hashlib
import hmac
import logging
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.jwt import create_purpose_token, decode_purpose_claims
from app.auth.password import hash_password, verify_password
from app.config import settings
from app.models.user import User
from app.services.email import (
    EmailMessage,
    EmailSendError,
    render_google_account_email,
    render_password_changed_email,
    render_password_reset_email,
    send_email,
)
from app.services.user import get_user_by_email

logger = logging.getLogger(__name__)

RESET_PURPOSE = "password_reset"


def _fingerprint(password_hash: str) -> str:
    # Keyed, so the token (whose payload anyone can read) reveals nothing
    # about the hash.
    return hmac.new(settings.secret_key.encode(), password_hash.encode(), hashlib.sha256).hexdigest()[:32]


def reset_token(user: User) -> str:
    assert user.password_hash is not None
    return create_purpose_token(
        user.id,
        RESET_PURPOSE,
        timedelta(minutes=settings.password_reset_token_minutes),
        extra={"ver": user.token_version, "pwd": _fingerprint(user.password_hash)},
    )


def deliver(to: str, message: EmailMessage) -> None:
    """Send an email from a background task, where an error has nowhere to go."""
    try:
        send_email(to, message)
    except EmailSendError:
        logger.exception("Password email could not be sent")


def forgot_password_email(db: Session, email: str) -> tuple[str, EmailMessage] | None:
    """The email to send for a forgot-password request, or None for an unknown address."""
    user = get_user_by_email(db, email.strip().lower())
    if user is None:
        return None
    if user.password_hash is None:
        return user.email, render_google_account_email(user)
    return user.email, render_password_reset_email(user, reset_token(user))


def user_for_reset_token(db: Session, token: str) -> User | None:
    claims = decode_purpose_claims(token, RESET_PURPOSE)
    if claims is None:
        return None
    user_id, payload = claims
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None or user.password_hash is None or payload.get("ver") != user.token_version:
        return None
    if not hmac.compare_digest(str(payload.get("pwd", "")), _fingerprint(user.password_hash)):
        return None
    return user


def set_password(db: Session, user: User, new_password: str) -> None:
    """Store a new password and sign out every session."""
    user.password_hash = hash_password(new_password)
    user.token_version += 1
    db.commit()


def check_current_password(user: User, password: str) -> bool:
    return user.password_hash is not None and verify_password(password, user.password_hash)


def changed_email(user: User) -> tuple[str, EmailMessage]:
    return user.email, render_password_changed_email(user)
