from collections.abc import Generator
from datetime import UTC, tzinfo
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.auth.cookie import CSRF_HEADER, SESSION_COOKIE
from app.auth.jwt import decode_access_token
from app.db.redis_client import OptionalRedis
from app.db.session import get_db as _yield_db_session
from app.models.user import User
from app.services import billing

# auto_error off: a browser sends the session cookie instead of the header.
security = HTTPBearer(auto_error=False)
READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
_session_factory: sessionmaker | None = None
_redis = OptionalRedis(None)


def configure_session_factory(session_factory: sessionmaker) -> None:
    global _session_factory
    _session_factory = session_factory


def configure_redis(redis: OptionalRedis) -> None:
    global _redis
    _redis = redis


def get_redis() -> OptionalRedis:
    return _redis


RedisDep = Annotated[OptionalRedis, Depends(get_redis)]


def get_db() -> Generator[Session, None, None]:
    if _session_factory is None:
        raise RuntimeError("Database not configured. Call configure_session_factory first.")
    yield from _yield_db_session(_session_factory)


DbSession = Annotated[Session, Depends(get_db)]


def get_current_user(
    request: Request,
    db: DbSession,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> User:
    if credentials is not None:
        token: str | None = credentials.credentials
    else:
        token = request.cookies.get(SESSION_COOKIE)
        if token and request.method not in READ_METHODS and CSRF_HEADER not in request.headers:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Missing CSRF header")
    claims = decode_access_token(token) if token else None
    user = db.scalar(select(User).where(User.id == claims[0])) if claims else None
    # A token older than the user's token_version was revoked by a logout.
    if claims is None or user is None or claims[1] != user.token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_current_user_id(user: CurrentUser) -> UUID:
    return user.id


CurrentUserId = Annotated[UUID, Depends(get_current_user_id)]


def get_user_tz(x_time_zone: Annotated[str | None, Header(max_length=64)] = None) -> tzinfo:
    """The browser's time zone (an IANA name), so "today" and "the same day"
    mean the user's. UTC when it's missing or unknown."""
    try:
        return ZoneInfo(x_time_zone) if x_time_zone else UTC
    except (KeyError, ValueError, OSError):
        return UTC


UserTz = Annotated[tzinfo, Depends(get_user_tz)]


def require_write_access(request: Request, user: CurrentUser) -> None:
    """Block changes to data unless the subscription is live. Reading and export stay open."""
    if not billing.billing_enabled() or request.method in READ_METHODS or billing.is_live(user):
        return
    raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="subscription_required")
