import pytest

from app.auth.cookie import SESSION_COOKIE
from app.config import settings

EMAIL = "user@example.com"
PASSWORD = "Securepass123!"
CSRF = {"X-Requested-With": "fetch"}


@pytest.fixture
def browser(client, monkeypatch):
    """A signed-in browser: the TestClient speaks plain HTTP, so Secure is off here."""
    monkeypatch.setattr(settings, "session_cookie_secure", False)
    client.post("/auth/register", json={"email": EMAIL, "password": PASSWORD})
    response = client.post("/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert response.status_code == 200
    return client


def test_login_sets_httponly_strict_cookie(client):
    client.post("/auth/register", json={"email": EMAIL, "password": PASSWORD})
    response = client.post("/auth/login", json={"email": EMAIL, "password": PASSWORD})
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f"{SESSION_COOKIE}=")
    assert "HttpOnly" in cookie
    assert "Secure" in cookie
    assert "SameSite=strict" in cookie
    # API clients still get the token in the body.
    assert response.json()["access_token"]


def test_cookie_authenticates_reads(browser):
    assert browser.get("/auth/me").json()["email"] == EMAIL


def test_cookie_writes_need_csrf_header(browser):
    body = {"outcome": "skipped", "step": 0}
    refused = browser.post("/auth/me/onboarding", json=body)
    assert refused.status_code == 403
    assert browser.post("/auth/me/onboarding", json=body, headers=CSRF).status_code == 200


def test_bearer_writes_need_no_csrf_header(client, auth_headers):
    response = client.post("/auth/me/onboarding", json={"outcome": "skipped", "step": 0}, headers=auth_headers)
    assert response.status_code == 200


def test_logout_revokes_and_clears_cookie(browser):
    old_cookie = browser.cookies.get(SESSION_COOKIE)
    response = browser.post("/auth/logout", headers=CSRF)
    assert response.status_code == 204
    assert f'{SESSION_COOKIE}=""' in response.headers["set-cookie"]
    assert browser.get("/auth/me").status_code == 401
    # The old cookie value is revoked server-side too.
    browser.cookies.set(SESSION_COOKIE, old_cookie)
    assert browser.get("/auth/me").status_code == 401


def test_logout_without_session_still_clears_cookie(client):
    response = client.post("/auth/logout")
    assert response.status_code == 204
    assert SESSION_COOKIE in response.headers["set-cookie"]


def test_change_password_sets_new_cookie(browser):
    response = browser.post(
        "/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "Brandnew456?"},
        headers=CSRF,
    )
    assert response.status_code == 200
    assert SESSION_COOKIE in response.headers["set-cookie"]
    # This browser stays signed in with the new cookie.
    assert browser.get("/auth/me").status_code == 200


def test_missing_credentials_is_401(client):
    assert client.get("/auth/me").status_code == 401
