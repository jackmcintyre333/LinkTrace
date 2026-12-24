"""Password strength on sign-up, and sign-in with Google."""

from datetime import UTC, datetime, timedelta

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app.auth import google
from app.config import settings

CLIENT_ID = "test-client.apps.googleusercontent.com"


# --- password rules ---------------------------------------------------------


@pytest.mark.parametrize(
    ("password", "missing"),
    [
        ("Short1!", "at least 8"),
        ("lowercase1!", "an uppercase letter"),
        ("UPPERCASE1!", "a lowercase letter"),
        ("NoNumbers!", "a number"),
        ("NoSymbol123", "a special character"),
    ],
)
def test_register_rejects_weak_password(client, password, missing):
    resp = client.post("/auth/register", json={"email": "weak@example.com", "password": password})
    assert resp.status_code == 422
    assert missing in str(resp.json()["detail"])


def test_register_accepts_strong_password(client):
    resp = client.post("/auth/register", json={"email": "ok@example.com", "password": "Str0ng!pass"})
    assert resp.status_code == 201


def test_weak_message_lists_every_missing_rule(client):
    resp = client.post("/auth/register", json={"email": "weak@example.com", "password": "abcdefgh"})
    msg = resp.json()["detail"][0]["msg"]
    assert msg == "Password must contain an uppercase letter, a number, a special character"


# --- Google -----------------------------------------------------------------


@pytest.fixture(scope="module")
def rsa_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def google_on(monkeypatch, rsa_key):
    """Turn Google sign-in on and trust a local key instead of fetching Google's."""
    monkeypatch.setattr(settings, "google_client_id", CLIENT_ID)

    class FakeJwks:
        def get_signing_key_from_jwt(self, token):
            return jwt.PyJWK.from_dict(
                {**jwt.algorithms.RSAAlgorithm.to_jwk(rsa_key.public_key(), as_dict=True), "alg": "RS256"}
            )

    monkeypatch.setattr(google, "_jwks_client", FakeJwks())


def make_token(rsa_key, **overrides):
    now = datetime.now(UTC)
    claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": "google-123",
        "email": "Sam@Example.com",
        "email_verified": True,
        "given_name": "Sam",
        "family_name": "Lee",
        "iat": now,
        "exp": now + timedelta(hours=1),
        **overrides,
    }
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, rsa_key, algorithm="RS256")


def google_login(client, token):
    return client.post("/auth/google", json={"credential": token})


def test_config_reports_client_id(client, google_on):
    assert client.get("/auth/config").json() == {"google_client_id": CLIENT_ID}


def test_google_off_by_default(client, monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", None)
    assert client.get("/auth/config").json() == {"google_client_id": None}
    assert google_login(client, "anything").status_code == 404


def test_google_creates_account_then_signs_in(client, google_on, rsa_key):
    first = google_login(client, make_token(rsa_key))
    assert first.status_code == 200
    assert first.json()["created"] is True

    me = client.get("/auth/me", headers={"Authorization": f"Bearer {first.json()['access_token']}"}).json()
    assert me["email"] == "sam@example.com"
    assert (me["first_name"], me["last_name"]) == ("Sam", "Lee")

    again = google_login(client, make_token(rsa_key))
    assert again.status_code == 200
    assert again.json()["created"] is False


def test_google_only_account_cannot_password_login(client, google_on, rsa_key):
    google_login(client, make_token(rsa_key))
    resp = client.post("/auth/login", json={"email": "sam@example.com", "password": ""})
    assert resp.status_code == 401


def test_google_links_existing_password_account(client, google_on, rsa_key):
    client.post("/auth/register", json={"email": "sam@example.com", "password": "Str0ng!pass"})
    resp = google_login(client, make_token(rsa_key))
    assert resp.status_code == 200
    assert resp.json()["created"] is False
    # The password still works after linking.
    assert client.post("/auth/login", json={"email": "sam@example.com", "password": "Str0ng!pass"}).status_code == 200


def test_google_matches_on_sub_after_email_change(client, google_on, rsa_key):
    google_login(client, make_token(rsa_key))
    resp = google_login(client, make_token(rsa_key, email="sam.new@example.com"))
    assert resp.json()["created"] is False


def test_google_refuses_second_google_account_for_same_email(client, google_on, rsa_key):
    google_login(client, make_token(rsa_key))
    resp = google_login(client, make_token(rsa_key, sub="google-other"))
    assert resp.status_code == 409


@pytest.mark.parametrize(
    "overrides",
    [
        {"email_verified": False},
        {"email_verified": None},
        {"aud": "someone-elses-client"},
        {"iss": "https://evil.example.com"},
        {"exp": datetime.now(UTC) - timedelta(hours=1)},
    ],
)
def test_google_rejects_bad_tokens(client, google_on, rsa_key, overrides):
    assert google_login(client, make_token(rsa_key, **overrides)).status_code == 401


def test_google_rejects_token_signed_by_another_key(client, google_on):
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    assert google_login(client, make_token(other)).status_code == 401


def test_google_rejects_garbage(client, google_on):
    assert google_login(client, "not-a-jwt").status_code == 401
