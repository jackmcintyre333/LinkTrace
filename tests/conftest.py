import pytest
from fakeredis import FakeAsyncRedis
from fastapi.testclient import TestClient

from app.config import settings
from app.main import create_app


@pytest.fixture(autouse=True)
def _no_real_redis(monkeypatch):
    # A REDIS_URL in a developer's .env must not leak into tests: counters
    # would carry over between runs and trip the login rate limit.
    monkeypatch.setattr(settings, "redis_url", None)


@pytest.fixture
def fake_redis():
    return FakeAsyncRedis(decode_responses=True)


@pytest.fixture
def redis_client(tmp_path, fake_redis):
    """Like ``client``, but with an in-memory Redis behind it."""
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", redis_client=fake_redis)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def client(tmp_path):
    db_path = tmp_path / "test.db"
    app = create_app(f"sqlite:///{db_path}")
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def auth_headers(client):
    client.post(
        "/auth/register",
        json={
            "email": "user@example.com",
            "password": "securepass123",
            "first_name": "Test",
            "last_name": "User",
        },
    )
    login = client.post(
        "/auth/login",
        json={"email": "user@example.com", "password": "securepass123"},
    )
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
