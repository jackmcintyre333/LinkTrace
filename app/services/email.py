import logging
from dataclasses import dataclass
from html import escape

import httpx

from app.config import settings
from app.models.connection import Connection
from app.models.user import User

logger = logging.getLogger(__name__)

RESEND_API_URL = "https://api.resend.com/emails"


class EmailSendError(Exception):
    pass


@dataclass
class EmailMessage:
    subject: str
    html: str
    text: str


def email_configured() -> bool:
    return bool(settings.resend_api_key)


def send_email(to: str, message: EmailMessage, idempotency_key: str | None = None) -> str | None:
    """Send through Resend and return its message id.

    Without RESEND_API_KEY the email is logged instead and None is returned,
    so local runs and demos work with no provider account. ``idempotency_key``
    lets Resend drop a duplicate if the worker crashed after sending but
    before recording it.
    """
    if not email_configured():
        # %r keeps the body on one log line. The body holds user-chosen text
        # (first_name); raw newlines would let a user write whole log records
        # of their own, which Fluent Bit parses as JSON and alarms count.
        logger.warning("RESEND_API_KEY not set; email to %s was NOT sent: %r %r", to, message.subject, message.text)
        return None

    headers = {"Authorization": f"Bearer {settings.resend_api_key}"}
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    try:
        response = httpx.post(
            RESEND_API_URL,
            json={
                "from": settings.email_from,
                "to": [to],
                "subject": message.subject,
                "html": message.html,
                "text": message.text,
            },
            headers=headers,
            timeout=15.0,
        )
    except httpx.HTTPError as exc:
        raise EmailSendError(f"Resend request failed: {exc}") from exc
    if response.status_code >= 300:
        raise EmailSendError(f"Resend returned {response.status_code}: {response.text[:500]}")
    return response.json().get("id")


def _link(path: str) -> str:
    return f"{settings.app_base_url.rstrip('/')}{path}"


def render_confirmation_email(user: User, token: str) -> EmailMessage:
    url = _link(f"/notifications/confirm?token={token}")
    name = user.first_name or "there"
    text = (
        f"Hi {name},\n\n"
        "Confirm that you want LinkTrace to email you when a follow-up with one of "
        f"your connections is due:\n\n{url}\n\n"
        f"This link expires in {settings.email_confirm_token_hours} hours. "
        "If you didn't ask for this, ignore this email and nothing will be sent."
    )
    html = (
        f"<p>Hi {escape(name)},</p>"
        "<p>Confirm that you want LinkTrace to email you when a follow-up with one "
        "of your connections is due.</p>"
        f'<p><a href="{escape(url)}">Confirm reminder emails</a></p>'
        f"<p>This link expires in {settings.email_confirm_token_hours} hours. "
        "If you didn't ask for this, ignore this email and nothing will be sent.</p>"
    )
    return EmailMessage(subject="Confirm your LinkTrace reminder emails", html=html, text=text)


def render_reminder_email(user: User, connection: Connection, unsubscribe_token: str) -> EmailMessage:
    person = " ".join(p for p in (connection.first_name, connection.last_name) if p) or (
        connection.email or connection.linkedin_url or "a connection"
    )
    connection_url = _link(f"/connections/{connection.id}")
    unsubscribe_url = _link(f"/notifications/unsubscribe?token={unsubscribe_token}")
    name = user.first_name or "there"

    details_text = []
    details_html = []
    if connection.job_title or connection.company:
        role = " at ".join(p for p in (connection.job_title, connection.company) if p)
        details_text.append(role)
        details_html.append(f"<p>{escape(role)}</p>")
    if connection.linkedin_url:
        details_text.append(f"LinkedIn: {connection.linkedin_url}")
        details_html.append(f'<p><a href="{escape(connection.linkedin_url)}">LinkedIn profile</a></p>')
    if connection.notes_summary:
        details_text.append(f"Notes: {connection.notes_summary}")
        details_html.append(f"<p><strong>Notes:</strong> {escape(connection.notes_summary)}</p>")

    text = "\n".join(
        [
            f"Hi {name},",
            "",
            f"It's time to follow up with {person}.",
            *details_text,
            "",
            f"Open in LinkTrace: {connection_url}",
            "",
            f"Stop reminder emails: {unsubscribe_url}",
        ]
    )
    html = (
        f"<p>Hi {escape(name)},</p>"
        f"<p>It's time to follow up with <strong>{escape(person)}</strong>.</p>"
        + "".join(details_html)
        + f'<p><a href="{escape(connection_url)}">Open in LinkTrace</a></p>'
        + f'<p style="font-size:12px;color:#666"><a href="{escape(unsubscribe_url)}">Stop reminder emails</a></p>'
    )
    return EmailMessage(subject=f"Time to follow up with {person}", html=html, text=text)


def render_password_reset_email(user: User, token: str) -> EmailMessage:
    url = _link(f"/reset-password?token={token}")
    name = user.first_name or "there"
    minutes = settings.password_reset_token_minutes
    text = (
        f"Hi {name},\n\n"
        f"Someone asked to reset the password for your LinkTrace account. Set a new one here:\n\n{url}\n\n"
        f"This link expires in {minutes} minutes and works once. "
        "If you didn't ask for this, ignore this email: your password stays the same."
    )
    html = (
        f"<p>Hi {escape(name)},</p>"
        "<p>Someone asked to reset the password for your LinkTrace account.</p>"
        f'<p><a href="{escape(url)}">Set a new password</a></p>'
        f"<p>This link expires in {minutes} minutes and works once. "
        "If you didn't ask for this, ignore this email: your password stays the same.</p>"
    )
    return EmailMessage(subject="Reset your LinkTrace password", html=html, text=text)


def render_google_account_email(user: User) -> EmailMessage:
    url = _link("/login")
    name = user.first_name or "there"
    text = (
        f"Hi {name},\n\n"
        "Someone asked to reset the password for your LinkTrace account, but you sign in "
        f'with Google, so there is no password to reset. Use "Sign in with Google" here:\n\n{url}\n\n'
        "If you didn't ask for this, you can ignore this email."
    )
    html = (
        f"<p>Hi {escape(name)},</p>"
        "<p>Someone asked to reset the password for your LinkTrace account, but you sign in "
        "with Google, so there is no password to reset.</p>"
        f'<p><a href="{escape(url)}">Sign in with Google</a></p>'
        "<p>If you didn't ask for this, you can ignore this email.</p>"
    )
    return EmailMessage(subject="Signing in to LinkTrace", html=html, text=text)


def render_password_changed_email(user: User) -> EmailMessage:
    url = _link("/forgot-password")
    name = user.first_name or "there"
    text = (
        f"Hi {name},\n\n"
        "The password for your LinkTrace account was just changed, and every device was signed out.\n\n"
        f"If this wasn't you, reset your password now: {url}"
    )
    html = (
        f"<p>Hi {escape(name)},</p>"
        "<p>The password for your LinkTrace account was just changed, and every device was signed out.</p>"
        f'<p>If this wasn\'t you, <a href="{escape(url)}">reset your password now</a>.</p>'
    )
    return EmailMessage(subject="Your LinkTrace password was changed", html=html, text=text)
