from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.main import create_app
from app.models.enums import ConnectionStatus, InteractionType


def test_healthcheck(tmp_path):
    db_path = tmp_path / "test.db"
    with TestClient(create_app(f"sqlite:///{db_path}")) as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}


def test_register_and_login(client):
    response = client.post(
        "/auth/register",
        json={"email": "new@example.com", "password": "password123"},
    )
    assert response.status_code == 201
    assert response.json()["email"] == "new@example.com"

    login = client.post(
        "/auth/login",
        json={"email": "new@example.com", "password": "password123"},
    )
    assert login.status_code == 200
    assert "access_token" in login.json()


def test_connection_happy_path(client, auth_headers):
    create = client.post(
        "/connections",
        headers=auth_headers,
        json={
            "first_name": "Sarah",
            "last_name": "Johnson",
            "email": "sarah@example.com",
            "linkedin_url": "https://www.linkedin.com/in/sarah-johnson",
            "job_title": "Engineer",
            "company": "Acme",
            "status": "not_connected",
        },
    )
    assert create.status_code == 201
    connection_id = create.json()["id"]
    assert create.json()["status"] == "not_connected"
    assert create.json()["next_followup_at"] is None

    update = client.put(
        f"/connections/{connection_id}",
        headers=auth_headers,
        json={"status": "connected"},
    )
    assert update.status_code == 200
    assert update.json()["status"] == "connected"
    assert update.json()["next_followup_at"] is not None

    interaction = client.post(
        f"/connections/{connection_id}/interactions",
        headers=auth_headers,
        json={
            "interaction_type": "coffee_chat",
            "outreach_method": "linkedin",
            "message": "Great conversation about backend roles.",
            "interaction_date": datetime.now(UTC).isoformat(),
        },
    )
    assert interaction.status_code == 422

    interaction = client.post(
        f"/connections/{connection_id}/interactions",
        headers=auth_headers,
        json={
            "interaction_type": "meeting",
            "outreach_method": "linkedin",
            "message": "Great conversation about backend roles.",
            "interaction_date": datetime.now(UTC).isoformat(),
        },
    )
    assert interaction.status_code == 201
    assert interaction.json()["outreach_method"] == "linkedin"

    history = client.get(
        f"/connections/{connection_id}/interactions",
        headers=auth_headers,
    )
    assert history.status_code == 200
    assert len(history.json()) == 1


def test_six_month_reminder_on_connected_status(client, auth_headers):
    create = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Alex", "status": "connected"},
    )
    connection = create.json()
    followup = datetime.fromisoformat(connection["next_followup_at"].replace("Z", "+00:00"))
    if followup.tzinfo is None:
        followup = followup.replace(tzinfo=UTC)
    expected = datetime.now(UTC) + timedelta(days=180)
    assert abs((followup - expected).total_seconds()) < 86400 * 2


def test_upcoming_reminders(client, auth_headers):
    past = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    create = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Due", "status": "connected"},
    )
    connection_id = create.json()["id"]
    client.put(
        f"/connections/{connection_id}",
        headers=auth_headers,
        json={"next_followup_at": past},
    )
    response = client.get("/reminders/upcoming", headers=auth_headers)
    assert response.status_code == 200
    assert len(response.json()) >= 1


def test_linkedin_enrich_without_api(client, auth_headers):
    response = client.post(
        "/connections/enrich",
        headers=auth_headers,
        json={"linkedin_url": "https://www.linkedin.com/in/jane-doe"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["linkedin_url"] == "https://www.linkedin.com/in/jane-doe"
    assert data["first_name"] == "Jane"
    assert data["last_name"] == "Doe"
    assert data["enriched"] is False


def test_soft_delete_hides_connection(client, auth_headers):
    create = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Hidden"},
    )
    connection_id = create.json()["id"]

    delete = client.delete(f"/connections/{connection_id}", headers=auth_headers)
    assert delete.status_code == 204

    get = client.get(f"/connections/{connection_id}", headers=auth_headers)
    assert get.status_code == 404

    listing = client.get("/connections", headers=auth_headers)
    assert all(c["id"] != connection_id for c in listing.json())


def test_unauthenticated_requests_rejected(client):
    response = client.get("/connections")
    assert response.status_code == 403
