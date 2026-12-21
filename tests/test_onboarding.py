"""First-run onboarding tour: POST /auth/me/onboarding records completion once."""


def test_new_user_has_not_onboarded(client, auth_headers):
    resp = client.get("/auth/me", headers=auth_headers)
    assert resp.status_code == 200
    assert resp.json()["onboarding_completed_at"] is None


def test_register_response_includes_field(client):
    resp = client.post("/auth/register", json={"email": "new@example.com", "password": "securepass123"})
    assert resp.status_code == 201
    body = resp.json()
    assert "onboarding_completed_at" in body
    assert body["onboarding_completed_at"] is None


def test_completed_sets_timestamp(client, auth_headers):
    resp = client.post("/auth/me/onboarding", json={"outcome": "completed", "step": 12}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["onboarding_completed_at"] is not None
    me = client.get("/auth/me", headers=auth_headers).json()
    assert me["onboarding_completed_at"] == resp.json()["onboarding_completed_at"]


def test_second_post_keeps_first_timestamp(client, auth_headers):
    first = client.post("/auth/me/onboarding", json={"outcome": "completed", "step": 12}, headers=auth_headers)
    second = client.post("/auth/me/onboarding", json={"outcome": "skipped", "step": 0}, headers=auth_headers)
    assert second.status_code == 200
    assert second.json()["onboarding_completed_at"] == first.json()["onboarding_completed_at"]


def test_skipped_sets_timestamp(client, auth_headers):
    resp = client.post("/auth/me/onboarding", json={"outcome": "skipped", "step": 0}, headers=auth_headers)
    assert resp.status_code == 200
    assert resp.json()["onboarding_completed_at"] is not None


def test_bad_outcome_rejected(client, auth_headers):
    resp = client.post("/auth/me/onboarding", json={"outcome": "abandoned", "step": 1}, headers=auth_headers)
    assert resp.status_code == 422
    assert client.get("/auth/me", headers=auth_headers).json()["onboarding_completed_at"] is None


def test_negative_step_rejected(client, auth_headers):
    resp = client.post("/auth/me/onboarding", json={"outcome": "completed", "step": -1}, headers=auth_headers)
    assert resp.status_code == 422


def test_requires_auth(client):
    # HTTPBearer rejects a missing header with 403 (as elsewhere in the app); a bad token gets 401.
    body = {"outcome": "completed", "step": 1}
    assert client.post("/auth/me/onboarding", json=body).status_code == 403
    bad = client.post("/auth/me/onboarding", json=body, headers={"Authorization": "Bearer not-a-token"})
    assert bad.status_code == 401
