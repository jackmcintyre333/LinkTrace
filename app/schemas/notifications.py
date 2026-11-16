from pydantic import BaseModel, EmailStr


class NotificationSettings(BaseModel):
    email: EmailStr
    email_notifications_enabled: bool
    # True once the user clicked the confirmation link. Reminder emails are
    # sent only when both flags are true.
    email_notifications_confirmed: bool


class SubscribeResponse(NotificationSettings):
    confirmation_sent: bool


class TokenRequest(BaseModel):
    token: str
