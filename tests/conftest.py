import pytest
from fastapi.testclient import TestClient

from app.main import create_app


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
