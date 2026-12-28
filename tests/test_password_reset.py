from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import select

from app.api import deps
from app.auth.jwt import create_access_token, create_purpose_token
from app.models.user import User
from app.services import email as email_service
from app.services import password as password_service
from app.services.email import EmailSendError

EMAIL = "user@example.com"
OLD = "Securepass123!"
NEW = "Brandnew456?"


class Outbox(list):
    fail = False


@pytest.fixture
def outbox(monkeypatch):
    sent = Outbox()

    def fake_send(to, message, idempotency_key=None):
        if sent.fail:
            raise EmailSendError("provider down")
        sent.append((to, message))
        return f"msg-{len(sent)}"

    monkeypatch.setattr(password_service, "send_email", fake_send)
    monkeypatch.setattr(email_service.settings, "resend_api_key", "test-key")
    return sent


def _token_from(message) -> str:
    url = next(word for word in message.text.split() if "token=" in word)
    return parse_qs(urlparse(url).query)["token"][0]


def _request_reset(client, outbox, email=EMAIL) -> str:
    response = client.post("/auth/forgot-password", json={"email": email})
    assert response.status_code == 202
    return _token_from(outbox[-1][1])


def _login(client, password):
    return client.post("/auth/login", json={"email": EMAIL, "password": password})


def _make_google_only_user(email="g@example.com"):
    with deps._session_factory() as db:
        db.add(User(email=email, password_hash=None, google_sub="google-123", first_name="Gee"))
        db.commit()


def test_reset_flow(client, auth_headers, outbox):
    token = _request_reset(client, outbox)
    assert outbox[0][0] == EMAIL
    assert "/reset-password?token=" in outbox[0][1].text

    assert client.post("/auth/reset-password", json={"token": token, "new_password": NEW}).status_code == 204

    assert _login(client, OLD).status_code == 401
    assert _login(client, NEW).status_code == 200
    # Every session was signed out.
    assert client.get("/auth/me", headers=auth_headers).status_code == 401
    # The owner is told.
    assert outbox[-1][0] == EMAIL
    assert outbox[-1][1].subject == "Your LinkTrace password was changed"


def test_same_reply_for_unknown_email(client, auth_headers, outbox):
    known = client.post("/auth/forgot-password", json={"email": EMAIL})
    unknown = client.post("/auth/forgot-password", json={"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    # Nothing is sent to addresses without an account.
    assert [to for to, _ in outbox] == [EMAIL]


def test_email_lookup_ignores_case(client, auth_headers, outbox):
    client.post("/auth/forgot-password", json={"email": "  USER@Example.com"})
    assert [to for to, _ in outbox] == [EMAIL]


def test_token_works_once(client, auth_headers, outbox):
    token = _request_reset(client, outbox)
    assert client.post("/auth/reset-password", json={"token": token, "new_password": NEW}).status_code == 204
    again = client.post("/auth/reset-password", json={"token": token, "new_password": "Another789#"})
    assert again.status_code == 400
    assert _login(client, NEW).status_code == 200


def test_using_one_link_voids_older_ones(client, auth_headers, outbox):
    first = _request_reset(client, outbox)
    second = _request_reset(client, outbox)
    assert client.post("/auth/reset-password", json={"token": second, "new_password": NEW}).status_code == 204
    assert client.post("/auth/reset-password", json={"token": first, "new_password": NEW}).status_code == 400


def test_logout_voids_unused_link(client, auth_headers, outbox):
    token = _request_reset(client, outbox)
    client.post("/auth/logout", headers=auth_headers)
    assert client.post("/auth/reset-password", json={"token": token, "new_password": NEW}).status_code == 400


def test_expired_and_forged_tokens_rejected(client, auth_headers, outbox):
    with deps._session_factory() as db:
        user = db.scalar(select(User).where(User.email == EMAIL))
        fingerprint = password_service._fingerprint(user.password_hash)
        expired = create_purpose_token(
            user.id, "password_reset", timedelta(seconds=-1), extra={"ver": 0, "pwd": fingerprint}
        )
        no_fingerprint = create_purpose_token(user.id, "password_reset", timedelta(minutes=5), extra={"ver": 0})
        wrong_purpose = create_purpose_token(
            user.id, "email_confirm", timedelta(minutes=5), extra={"ver": 0, "pwd": fingerprint}
        )
    for token in (expired, no_fingerprint, wrong_purpose, "not-a-token"):
        response = client.post("/auth/reset-password", json={"token": token, "new_password": NEW})
        assert response.status_code == 400, token
    assert _login(client, OLD).status_code == 200


def test_reset_token_is_not_a_session(client, auth_headers, outbox):
    token = _request_reset(client, outbox)
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_reset_enforces_password_rules(client, auth_headers, outbox):
    token = _request_reset(client, outbox)
    weak = client.post("/auth/reset-password", json={"token": token, "new_password": "alllowercase"})
    assert weak.status_code == 422
    # The link still works after a rejected attempt.
    assert client.post("/auth/reset-password", json={"token": token, "new_password": NEW}).status_code == 204


def test_google_only_account_gets_sign_in_note(client, outbox):
    _make_google_only_user()
    response = client.post("/auth/forgot-password", json={"email": "g@example.com"})
    assert response.status_code == 202
    to, message = outbox[-1]
    assert to == "g@example.com"
    assert "token=" not in message.text
    assert "Google" in message.text


def test_email_failure_does_not_change_reply(client, auth_headers, outbox):
    outbox.fail = True
    response = client.post("/auth/forgot-password", json={"email": EMAIL})
    assert response.status_code == 202


def test_forgot_password_rate_limit_per_email(redis_client):
    for _ in range(3):
        assert redis_client.post("/auth/forgot-password", json={"email": "a@example.com"}).status_code == 202
    limited = redis_client.post("/auth/forgot-password", json={"email": "a@example.com"})
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers
    # Another address from the same client is still under the per-IP limit.
    assert redis_client.post("/auth/forgot-password", json={"email": "b@example.com"}).status_code == 202


def test_forgot_password_rate_limit_per_ip(redis_client):
    for i in range(10):
        response = redis_client.post("/auth/forgot-password", json={"email": f"u{i}@example.com"})
        assert response.status_code == 202
    assert redis_client.post("/auth/forgot-password", json={"email": "u99@example.com"}).status_code == 429


# --- change password (logged in) ---


def test_change_password(client, auth_headers, outbox):
    response = client.post(
        "/auth/change-password",
        headers=auth_headers,
        json={"current_password": OLD, "new_password": NEW},
    )
    assert response.status_code == 200
    new_headers = {"Authorization": f"Bearer {response.json()['access_token']}"}

    # This tab stays signed in with the new token; the old token is revoked.
    assert client.get("/auth/me", headers=new_headers).status_code == 200
    assert client.get("/auth/me", headers=auth_headers).status_code == 401
    assert _login(client, NEW).status_code == 200
    assert _login(client, OLD).status_code == 401
    assert outbox[-1][1].subject == "Your LinkTrace password was changed"


def test_change_password_wrong_current(client, auth_headers, outbox):
    response = client.post(
        "/auth/change-password",
        headers=auth_headers,
        json={"current_password": "Wrongpass1!", "new_password": NEW},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Current password is incorrect"
    assert client.get("/auth/me", headers=auth_headers).status_code == 200
    assert outbox == []


def test_change_password_enforces_rules(client, auth_headers):
    response = client.post(
        "/auth/change-password",
        headers=auth_headers,
        json={"current_password": OLD, "new_password": "short"},
    )
    assert response.status_code == 422


def test_change_password_requires_login(client):
    response = client.post("/auth/change-password", json={"current_password": OLD, "new_password": NEW})
    assert response.status_code in (401, 403)


def test_change_password_google_only(client):
    _make_google_only_user()
    with deps._session_factory() as db:
        user = db.scalar(select(User).where(User.email == "g@example.com"))
        headers = {"Authorization": f"Bearer {create_access_token(user.id, user.token_version)}"}
    assert client.get("/auth/me", headers=headers).json()["has_password"] is False
    response = client.post("/auth/change-password", headers=headers, json={"current_password": "", "new_password": NEW})
    assert response.status_code == 400


def test_me_reports_has_password(client, auth_headers):
    assert client.get("/auth/me", headers=auth_headers).json()["has_password"] is True


def test_change_password_rate_limit(redis_client):
    redis_client.post("/auth/register", json={"email": EMAIL, "password": OLD})
    token = redis_client.post("/auth/login", json={"email": EMAIL, "password": OLD}).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    body = {"current_password": "Wrongpass1!", "new_password": NEW}
    for _ in range(5):
        assert redis_client.post("/auth/change-password", headers=headers, json=body).status_code == 400
    assert redis_client.post("/auth/change-password", headers=headers, json=body).status_code == 429
