import asyncio

import httpx
import pytest
from fakeredis import FakeAsyncRedis
from fastapi.testclient import TestClient

from app.main import create_app


def _down_client(tmp_path):
    # fakeredis with connected=False raises ConnectionError on every call,
    # the same as a real Redis that is unreachable.
    redis = FakeAsyncRedis(decode_responses=True, connected=False)
    return TestClient(create_app(f"sqlite:///{tmp_path / 'test.db'}", redis_client=redis))


def test_health_reports_redis_ok(redis_client):
    assert redis_client.get("/health").json() == {"status": "ok", "redis": "ok"}


def test_health_stays_up_when_redis_is_down(tmp_path):
    with _down_client(tmp_path) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "redis": "down"}


def _register(client, email="user@example.com", password="Securepass123!"):
    client.post("/auth/register", json={"email": email, "password": password})


def _login(client, email="user@example.com", password="Securepass123!", ip=None):
    headers = {"X-Forwarded-For": ip} if ip else {}
    return client.post("/auth/login", json={"email": email, "password": password}, headers=headers)


def test_login_limited_per_email(redis_client, monkeypatch):
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "LOGIN_PER_EMAIL", rate_limit.Limit("login-email", 3, 900))
    _register(redis_client)
    for _ in range(3):
        assert _login(redis_client, password="wrong-password").status_code == 401

    blocked = _login(redis_client)  # even the right password
    assert blocked.status_code == 429
    assert 0 < int(blocked.headers["Retry-After"]) <= 900


def test_login_email_limit_ignores_case(redis_client, monkeypatch):
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "LOGIN_PER_EMAIL", rate_limit.Limit("login-email", 2, 900))
    _register(redis_client)
    _login(redis_client, email="User@Example.com", password="wrong-password")
    _login(redis_client, email="USER@example.com ", password="wrong-password")
    assert _login(redis_client).status_code == 429


def test_login_limited_per_ip_across_emails(redis_client, monkeypatch):
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "LOGIN_PER_IP", rate_limit.Limit("login-ip", 3, 60))
    for i in range(3):
        _login(redis_client, email=f"guess{i}@example.com")
    assert _login(redis_client, email="another@example.com").status_code == 429


def test_login_works_when_redis_is_down(tmp_path):
    with _down_client(tmp_path) as client:
        _register(client)
        assert _login(client).status_code == 200


def test_login_counter_expires_in_redis(redis_client, fake_redis):
    _register(redis_client)
    _login(redis_client)
    ttl = asyncio.run(fake_redis.ttl("linktrace:rl:login-email:user@example.com:testclient"))
    assert 0 < ttl <= 900


def _auth(client, email="user@example.com"):
    _register(client, email=email)
    return {"Authorization": f"Bearer {_login(client, email=email).json()['access_token']}"}


def _enrich(client, headers, url="https://www.linkedin.com/in/sarah-johnson"):
    return client.post("/connections/enrich", headers=headers, json={"linkedin_url": url})


def test_enrich_limited_per_user(redis_client, monkeypatch):
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "ENRICH_PER_USER", rate_limit.Limit("enrich-user", 2, 3600))
    alice = _auth(redis_client, "alice@example.com")
    bob = _auth(redis_client, "bob@example.com")

    assert _enrich(redis_client, alice).status_code == 200
    assert _enrich(redis_client, alice).status_code == 200
    assert _enrich(redis_client, alice).status_code == 429
    # Counted per user, so Bob is unaffected.
    assert _enrich(redis_client, bob).status_code == 200


@pytest.fixture
def fake_enrichment_api(monkeypatch):
    """Stands in for the outside API and counts how often it is called."""
    from app.config import settings
    from app.schemas.connection import LinkedInEnrichResponse
    from app.services import linkedin_enrichment

    calls = []

    async def fake(url):
        calls.append(url)
        return LinkedInEnrichResponse(
            linkedin_url=url,
            first_name="Sarah",
            company="Acme",
            enriched=True,
            message="Profile enriched via external API.",
        )

    monkeypatch.setattr(settings, "linkedin_enrichment_api_url", "https://enrich.example/api")
    monkeypatch.setattr(linkedin_enrichment, "_enrich_via_api", fake)
    return calls


def test_enrich_result_is_cached_across_users(redis_client, fake_redis, fake_enrichment_api):
    alice = _auth(redis_client, "alice@example.com")
    bob = _auth(redis_client, "bob@example.com")

    first = _enrich(redis_client, alice, "https://www.linkedin.com/in/sarah-johnson")
    # Same profile written differently: normalizes to the same cache key.
    second = _enrich(redis_client, bob, "http://linkedin.com/in/sarah-johnson/")

    assert len(fake_enrichment_api) == 1
    assert second.json()["company"] == "Acme"
    assert second.json()["enriched"] is True
    assert first.json()["linkedin_url"] == second.json()["linkedin_url"]

    ttl = asyncio.run(fake_redis.ttl("linktrace:enrich:v1:https://www.linkedin.com/in/sarah-johnson"))
    assert 6 * 24 * 3600 < ttl <= 7 * 24 * 3600


def test_enrich_failures_are_not_cached(redis_client, fake_enrichment_api, monkeypatch):
    from app.services import linkedin_enrichment

    working = linkedin_enrichment._enrich_via_api

    async def broken(url):
        raise httpx.ConnectError("enrichment API down")

    headers = _auth(redis_client)
    monkeypatch.setattr(linkedin_enrichment, "_enrich_via_api", broken)
    with pytest.raises(httpx.ConnectError):
        _enrich(redis_client, headers)

    monkeypatch.setattr(linkedin_enrichment, "_enrich_via_api", working)
    assert _enrich(redis_client, headers).json()["enriched"] is True
    assert len(fake_enrichment_api) == 1


def test_enrich_fallback_is_not_cached(redis_client, fake_redis):
    # No API configured: the slug-guess fallback must not fill the cache.
    _enrich(redis_client, _auth(redis_client))
    assert asyncio.run(fake_redis.keys("linktrace:enrich:*")) == []


def test_enrich_works_when_redis_is_down(tmp_path, fake_enrichment_api):
    with _down_client(tmp_path) as client:
        headers = _auth(client)
        assert _enrich(client, headers).json()["enriched"] is True
        assert _enrich(client, headers).json()["enriched"] is True
    assert len(fake_enrichment_api) == 2


def test_login_lockout_does_not_block_other_clients(redis_client, monkeypatch):
    # Bad passwords from one client must not lock the owner out from theirs
    # (security audit 2026-12-21, F-c0ed307184).
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "LOGIN_PER_EMAIL", rate_limit.Limit("login-email", 3, 900))
    monkeypatch.setattr(rate_limit, "client_ip", lambda request: request.headers.get("X-Test-IP", "owner"))
    _register(redis_client)
    for _ in range(5):
        redis_client.post(
            "/auth/login",
            json={"email": "user@example.com", "password": "wrong-password"},
            headers={"X-Test-IP": "attacker"},
        )
    assert _login(redis_client).status_code == 200


def test_register_limited_per_ip(redis_client, monkeypatch):
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "REGISTER_PER_IP", rate_limit.Limit("register-ip", 2, 3600))
    for i in range(2):
        assert (
            redis_client.post(
                "/auth/register", json={"email": f"u{i}@example.com", "password": "Securepass123!"}
            ).status_code
            == 201
        )
    blocked = redis_client.post("/auth/register", json={"email": "u9@example.com", "password": "Securepass123!"})
    assert blocked.status_code == 429


def test_subscribe_limited_per_user(redis_client, monkeypatch):
    from app.api import rate_limit

    monkeypatch.setattr(rate_limit, "SUBSCRIBE_PER_USER", rate_limit.Limit("subscribe-user", 2, 3600))
    _register(redis_client)
    token = _login(redis_client).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    for _ in range(2):
        assert redis_client.post("/notifications/email/subscribe", headers=headers).status_code == 200
    assert redis_client.post("/notifications/email/subscribe", headers=headers).status_code == 429
