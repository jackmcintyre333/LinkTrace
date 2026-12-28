"""The browser session lives in an HttpOnly cookie, out of reach of page
scripts, so an XSS bug can't read and walk off with it. API clients (load
tests, scripts) keep using the Bearer token from the login response."""

from fastapi import Response

from app.config import settings

SESSION_COOKIE = "linktrace_session"
# Cookie-authenticated writes must carry this header. A cross-origin page can
# only add a custom header after a CORS preflight, which only our origins
# pass, so a forged form post or fetch from elsewhere is refused.
CSRF_HEADER = "X-Requested-With"


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.access_token_expire_minutes * 60,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="strict",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE, httponly=True, secure=settings.session_cookie_secure, samesite="strict", path="/"
    )
