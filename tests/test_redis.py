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


def _register(client, email="user@example.com", password="securepass123"):
    client.post("/auth/register", json={"email": email, "password": password})


def _login(client, email="user@example.com", password="securepass123", ip=None):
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
    import asyncio

    _register(redis_client)
    _login(redis_client)
    ttl = asyncio.run(fake_redis.ttl("linktrace:rl:login-email:user@example.com"))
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
