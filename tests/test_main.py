from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.main import create_app


def test_healthcheck(tmp_path):
    db_path = tmp_path / "test.db"
    with TestClient(create_app(f"sqlite:///{db_path}")) as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok", "redis": "disabled"}


def test_register_and_login(client):
    response = client.post(
        "/auth/register",
        json={"email": "new@example.com", "password": "Password123!"},
    )
    assert response.status_code == 201
    assert response.json()["email"] == "new@example.com"

    login = client.post(
        "/auth/login",
        json={"email": "new@example.com", "password": "Password123!"},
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
    # Newest first: the meeting, the manual status edit, then the creation entry.
    entries = history.json()
    assert [e["interaction_type"] for e in entries] == ["meeting", "status_change", "status_change"]
    assert (entries[1]["status_from"], entries[1]["status_to"]) == ("not_connected", "connected")
    assert (entries[2]["status_from"], entries[2]["status_to"]) == (None, "not_connected")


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


def test_upcoming_reminders(client, auth_headers, set_followup):
    past = datetime.now(UTC) - timedelta(days=1)
    create = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Due", "status": "connected"},
    )
    set_followup(create.json()["id"], past)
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
    assert response.status_code == 401


def _history(client, auth_headers, connection_id):
    response = client.get(f"/connections/{connection_id}/interactions", headers=auth_headers)
    assert response.status_code == 200
    return response.json()


def test_status_edits_are_recorded_with_their_followup(client, auth_headers):
    connection = client.post("/connections", headers=auth_headers, json={"first_name": "Ria"}).json()

    updated = client.put(f"/connections/{connection['id']}", headers=auth_headers, json={"status": "connected"}).json()

    latest = _history(client, auth_headers, connection["id"])[0]
    assert latest["interaction_type"] == "status_change"
    assert (latest["status_from"], latest["status_to"]) == ("not_connected", "connected")
    assert latest["followup_reminder_date"] == updated["next_followup_at"]


def test_non_status_edits_add_no_history(client, auth_headers):
    connection = client.post(
        "/connections", headers=auth_headers, json={"first_name": "Lee", "status": "pending"}
    ).json()
    client.put(f"/connections/{connection['id']}", headers=auth_headers, json={"company": "Acme"})
    client.put(f"/connections/{connection['id']}", headers=auth_headers, json={"status": "pending"})
    assert len(_history(client, auth_headers, connection["id"])) == 1


def test_interaction_records_the_status_move_it_caused(client, auth_headers):
    connection = client.post(
        "/connections", headers=auth_headers, json={"first_name": "Kai", "status": "pending"}
    ).json()

    logged = client.post(
        f"/connections/{connection['id']}/interactions",
        headers=auth_headers,
        json={"interaction_type": "call", "message": "Said yes to a coffee."},
    )
    assert logged.status_code == 201
    entry = logged.json()
    assert (entry["status_from"], entry["status_to"]) == ("pending", "connected")

    refreshed = client.get(f"/connections/{connection['id']}", headers=auth_headers).json()
    assert entry["followup_reminder_date"] == refreshed["next_followup_at"]

    # The event carries the move itself; no separate status_change row.
    assert [e["interaction_type"] for e in _history(client, auth_headers, connection["id"])] == [
        "call",
        "status_change",
    ]


def test_interaction_with_already_connected_person_has_no_status_move(client, auth_headers):
    connection = client.post(
        "/connections", headers=auth_headers, json={"first_name": "Mo", "status": "connected"}
    ).json()
    entry = client.post(
        f"/connections/{connection['id']}/interactions",
        headers=auth_headers,
        json={"interaction_type": "email"},
    ).json()
    assert entry["status_from"] is None and entry["status_to"] is None


def test_status_change_cannot_be_logged_by_client(client, auth_headers):
    connection = client.post("/connections", headers=auth_headers, json={"first_name": "Sam"}).json()
    response = client.post(
        f"/connections/{connection['id']}/interactions",
        headers=auth_headers,
        json={"interaction_type": "status_change"},
    )
    assert response.status_code == 422


def test_logout_revokes_existing_tokens(client):
    # Security audit 2026-12-21 (X-e3cc35c9f3): logout used to clear only the
    # browser copy, leaving the token valid for its full lifetime.
    client.post("/auth/register", json={"email": "bye@example.com", "password": "Securepass123!"})
    token = client.post("/auth/login", json={"email": "bye@example.com", "password": "Securepass123!"}).json()[
        "access_token"
    ]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/auth/me", headers=headers).status_code == 200

    assert client.post("/auth/logout", headers=headers).status_code == 204
    assert client.get("/auth/me", headers=headers).status_code == 401
    assert client.get("/connections", headers=headers).status_code == 401

    fresh = client.post("/auth/login", json={"email": "bye@example.com", "password": "Securepass123!"}).json()[
        "access_token"
    ]
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {fresh}"}).status_code == 200


def test_token_without_version_still_works(client):
    # Tokens issued before token_version existed have no "ver" claim.
    import jwt

    from app.auth.jwt import ALGORITHM
    from app.config import settings

    client.post("/auth/register", json={"email": "old@example.com", "password": "Securepass123!"})
    me = client.post("/auth/login", json={"email": "old@example.com", "password": "Securepass123!"}).json()[
        "access_token"
    ]
    sub = jwt.decode(me, options={"verify_signature": False})["sub"]
    legacy = jwt.encode({"sub": sub, "exp": 4_102_444_800}, settings.secret_key, algorithm=ALGORITHM)
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {legacy}"}).status_code == 200


def test_security_headers_on_every_response(client):
    for path in ("/health", "/openapi.json", "/auth/me", "/connections/not-a-real-id"):
        response = client.get(path)
        assert response.headers["X-Content-Type-Options"] == "nosniff", path
        assert response.headers["Cross-Origin-Resource-Policy"] == "same-origin", path
        assert response.headers["Cache-Control"] == "no-store", path
