from datetime import UTC, datetime, timedelta
from uuid import UUID

from jose import JWTError, jwt

from app.config import settings

ALGORITHM = "HS256"


def create_access_token(subject: UUID) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {"sub": str(subject), "exp": expire}
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> UUID | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        # Purpose tokens (email links) share the signing key, so they must
        # never be accepted as a login session.
        if payload.get("purpose") is not None:
            return None
        sub = payload.get("sub")
        if sub is None:
            return None
        return UUID(sub)
    except (JWTError, ValueError):
        return None


def create_purpose_token(subject: UUID, purpose: str, expires_in: timedelta | None = None) -> str:
    """Signed single-purpose token for links in emails (confirm, unsubscribe)."""
    payload: dict = {"sub": str(subject), "purpose": purpose}
    if expires_in is not None:
        payload["exp"] = datetime.now(UTC) + expires_in
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_purpose_token(token: str, purpose: str) -> UUID | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        if payload.get("purpose") != purpose or payload.get("sub") is None:
            return None
        return UUID(payload["sub"])
    except (JWTError, ValueError):
        return None
