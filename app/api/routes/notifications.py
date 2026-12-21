import logging

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import CurrentUser, DbSession
from app.api.rate_limit import limit_subscribe
from app.models.user import User
from app.schemas.notifications import NotificationSettings, SubscribeResponse, TokenRequest
from app.services import notification_prefs
from app.services.email import EmailSendError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/notifications", tags=["notifications"])


def _settings(user: User) -> NotificationSettings:
    return NotificationSettings(
        email=user.email,
        email_notifications_enabled=user.email_notifications_enabled,
        email_notifications_confirmed=user.email_notifications_confirmed_at is not None,
    )


@router.get("/settings", response_model=NotificationSettings)
def get_settings(current_user: CurrentUser) -> NotificationSettings:
    return _settings(current_user)


@router.post("/email/subscribe", response_model=SubscribeResponse, dependencies=[Depends(limit_subscribe)])
def subscribe(db: DbSession, current_user: CurrentUser) -> SubscribeResponse:
    try:
        sent = notification_prefs.subscribe(db, current_user)
    except EmailSendError as exc:
        logger.error("Confirmation email to user %s failed: %s", current_user.id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="We couldn't send the confirmation email. Please try again later.",
        ) from exc
    return SubscribeResponse(**_settings(current_user).model_dump(), confirmation_sent=sent)


# Unauthenticated: the user arrives from the link in their inbox, possibly on
# a device where they are not logged in. The signed token is the credential.
@router.post("/email/confirm", response_model=NotificationSettings)
def confirm(payload: TokenRequest, db: DbSession) -> NotificationSettings:
    user = notification_prefs.confirm(db, payload.token)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirmation link is invalid or has expired",
        )
    return _settings(user)


@router.post("/email/unsubscribe", response_model=NotificationSettings)
def unsubscribe(db: DbSession, current_user: CurrentUser) -> NotificationSettings:
    notification_prefs.unsubscribe(db, current_user)
    return _settings(current_user)


@router.post("/email/unsubscribe-link", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe_link(payload: TokenRequest, db: DbSession) -> None:
    if not notification_prefs.unsubscribe_by_token(db, payload.token):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsubscribe link is invalid")
