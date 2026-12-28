import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator
from pydantic_core import PydanticCustomError

# Checked whenever a password is set (sign-up, reset, change), never at
# login, so accounts made under the old rule still sign in.
# The frontend shows the same list (frontend/src/lib/passwordRules.ts).
PASSWORD_RULES: list[tuple[str, str]] = [
    (r"[A-Z]", "an uppercase letter"),
    (r"[a-z]", "a lowercase letter"),
    (r"[0-9]", "a number"),
    (r"[^A-Za-z0-9]", "a special character"),
]


def check_password_strength(password: str) -> str:
    missing = [label for pattern, label in PASSWORD_RULES if not re.search(pattern, password)]
    if missing:
        # A custom error keeps pydantic's "Value error, " prefix out of the
        # message the user sees.
        raise PydanticCustomError("weak_password", "Password must contain " + ", ".join(missing))
    return password


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    first_name: str | None = None
    last_name: str | None = None

    @field_validator("password")
    @classmethod
    def _strong_password(cls, password: str) -> str:
        return check_password_strength(password)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=2048)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _strong_password(cls, password: str) -> str:
        return check_password_strength(password)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _strong_password(cls, password: str) -> str:
        return check_password_strength(password)


class MessageResponse(BaseModel):
    detail: str


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class GoogleLogin(BaseModel):
    # The ID token (a JWT) Google Identity Services hands the browser.
    credential: str = Field(min_length=1, max_length=4096)


class GoogleTokenResponse(TokenResponse):
    # True when this sign-in made a new account, so the client can start
    # the trial the way email sign-up does.
    created: bool = False


class AuthConfig(BaseModel):
    google_client_id: str | None = None


class UserResponse(BaseModel):
    id: UUID
    email: EmailStr
    first_name: str | None
    last_name: str | None
    onboarding_completed_at: datetime | None = None
    subscription_status: str | None = None
    trial_ends_at: datetime | None = None
    current_period_end: datetime | None = None
    cancel_at_period_end: bool = False
    is_founding_member: bool = False
    # False for Google-only accounts, which have no password to change.
    has_password: bool = True

    model_config = {"from_attributes": True}


class OnboardingUpdate(BaseModel):
    outcome: Literal["completed", "skipped"]
    step: int = Field(ge=0, le=100)
