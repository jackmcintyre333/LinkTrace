from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from jwt import PyJWTError as JWTError

from app.config import settings

ALGORITHM = "HS256"


def create_access_token(subject: UUID, version: int = 0) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {"sub": str(subject), "exp": expire, "ver": version}
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> tuple[UUID, int] | None:
    """Return (user id, token version), or None for an invalid token.

    Tokens issued before versions existed have no "ver" and count as 0.
    """
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        # Purpose tokens (email links) share the signing key, so they must
        # never be accepted as a login session.
        if payload.get("purpose") is not None:
            return None
        sub = payload.get("sub")
        version = payload.get("ver", 0)
        if sub is None or not isinstance(version, int):
            return None
        return UUID(sub), version
    except (JWTError, ValueError):
        return None


def create_purpose_token(
    subject: UUID, purpose: str, expires_in: timedelta | None = None, extra: dict | None = None
) -> str:
    """Signed single-purpose token for links in emails (confirm, unsubscribe, reset)."""
    payload: dict = {**(extra or {}), "sub": str(subject), "purpose": purpose}
    if expires_in is not None:
        payload["exp"] = datetime.now(UTC) + expires_in
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_purpose_token(token: str, purpose: str) -> UUID | None:
    claims = decode_purpose_claims(token, purpose)
    return claims[0] if claims else None


def decode_purpose_claims(token: str, purpose: str) -> tuple[UUID, dict] | None:
    """Like decode_purpose_token, but also returns the whole payload."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        if payload.get("purpose") != purpose or payload.get("sub") is None:
            return None
        return UUID(payload["sub"]), payload
    except (JWTError, ValueError):
        return None
