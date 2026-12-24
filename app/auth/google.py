"""Verify the ID token Google Identity Services gives the browser.

The browser shows Google's sign-in button and gets back a signed JWT. We
check its signature against Google's published keys, that it was issued for
our client ID, and that Google has verified the email. No client secret is
needed for this flow.
"""

from dataclasses import dataclass

import jwt

from app.config import settings

GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}

# PyJWKClient caches the keys, so most sign-ins make no request to Google.
_jwks_client = jwt.PyJWKClient(GOOGLE_CERTS_URL, cache_keys=True, lifespan=6 * 60 * 60)


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    first_name: str | None
    last_name: str | None


def verify_google_id_token(token: str) -> GoogleIdentity | None:
    """Return who the token is for, or None if it isn't a valid Google sign-in for this app."""
    if not settings.google_client_id:
        return None
    try:
        key = _jwks_client.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            key.key,
            algorithms=["RS256"],
            audience=settings.google_client_id,
            options={"require": ["exp", "iat", "iss", "sub", "aud"]},
            leeway=30,
        )
    except jwt.PyJWTError:
        return None
    if claims.get("iss") not in GOOGLE_ISSUERS:
        return None
    # Without a verified email, anyone could claim someone else's address and
    # be linked into their account.
    if claims.get("email_verified") is not True or not claims.get("email"):
        return None
    return GoogleIdentity(
        sub=str(claims["sub"]),
        email=str(claims["email"]).lower(),
        first_name=claims.get("given_name"),
        last_name=claims.get("family_name"),
    )
