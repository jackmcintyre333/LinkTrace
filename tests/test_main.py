from fastapi.testclient import TestClient

from app.main import create_app


def test_healthcheck(tmp_path):
    db_path = tmp_path / "test.db"
    with TestClient(create_app(f"sqlite:///{db_path}")) as client:
        response = client.get("/health")

        assert response.status_code == 200
        assert response.json() == {"status": "ok"}


def test_create_link_check_success(tmp_path):
    db_path = tmp_path / "test.db"
    with TestClient(create_app(f"sqlite:///{db_path}")) as client:
        response = client.post("/link-checks", json={"url": "https://example.com"})

        assert response.status_code == 200
        payload = response.json()
        assert payload["id"] > 0
        assert payload["url"] == "https://example.com/"
