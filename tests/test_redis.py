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
