"""Business events: one JSON line per action on stdout, picked up by Fluent Bit
and counted in CloudWatch Logs Insights (see docs/analytics-events.md)."""

import json

from app import analytics


def _events(capsys) -> list[dict]:
    lines = capsys.readouterr().out.splitlines()
    parsed = []
    for line in lines:
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if isinstance(record, dict) and record.get("type") == "business_event":
            parsed.append(record)
    return parsed


def _names(capsys) -> list[str]:
    return [e["event"] for e in _events(capsys)]


def test_emit_writes_one_json_line(capsys):
    analytics.emit("user_signed_up", user_id="abc")
    (event,) = _events(capsys)
    assert event["event"] == "user_signed_up"
    assert event["user_id"] == "abc"
    assert event["ts"].endswith("+00:00")


def test_emit_never_raises(capsys):
    class Unserialisable:
        def __str__(self):
            raise RuntimeError("boom")

    analytics.emit("user_signed_up", user_id=Unserialisable())
    assert _events(capsys) == []


def test_signup_and_login_emit_events(client, capsys):
    client.post(
        "/auth/register",
        json={"email": "a@example.com", "password": "Securepass123!", "first_name": "A", "last_name": "B"},
    )
    client.post("/auth/login", json={"email": "a@example.com", "password": "Securepass123!"})
    client.post("/auth/login", json={"email": "a@example.com", "password": "wrong-password"})
    assert _names(capsys) == ["user_signed_up", "user_logged_in"]


def test_events_carry_no_email(client, capsys):
    client.post(
        "/auth/register",
        json={"email": "a@example.com", "password": "Securepass123!", "first_name": "A", "last_name": "B"},
    )
    assert "a@example.com" not in capsys.readouterr().out


def test_connection_and_interaction_emit_events(client, auth_headers, capsys):
    capsys.readouterr()
    created = client.post(
        "/connections",
        json={
            "first_name": "Ada",
            "last_name": "Lovelace",
            "linkedin_url": "https://www.linkedin.com/in/ada",
            "status": "connected",
        },
        headers=auth_headers,
    )
    assert created.status_code == 201, created.text
    logged = client.post(
        f"/connections/{created.json()['id']}/interactions",
        json={"interaction_type": "meeting", "outreach_method": "linkedin"},
        headers=auth_headers,
    )
    assert logged.status_code == 201, logged.text
    events = _events(capsys)
    assert [e["event"] for e in events] == ["connection_added", "interaction_logged"]
    assert events[0]["status"] == "connected"
    assert events[1]["interaction_type"] == "meeting"


def test_spreadsheet_import_emits_counts(client, auth_headers, capsys):
    capsys.readouterr()
    resp = client.post(
        "/connections/import",
        json={
            "default_date": "2026-12-01",
            "rows": [
                {
                    "row_number": 2,
                    "first_name": "Grace",
                    "last_name": "Hopper",
                    "linkedin_url": "https://www.linkedin.com/in/grace",
                }
            ],
        },
        headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    (event,) = _events(capsys)
    assert event["event"] == "spreadsheet_imported"
    assert event["created"] == resp.json()["created"]


def test_onboarding_emits_events_with_replay_flag(client, auth_headers, capsys):
    capsys.readouterr()
    first = client.post("/auth/me/onboarding", json={"outcome": "completed", "step": 12}, headers=auth_headers)
    assert first.status_code == 200, first.text
    second = client.post("/auth/me/onboarding", json={"outcome": "skipped", "step": 3}, headers=auth_headers)
    assert second.status_code == 200, second.text
    user_id = client.get("/auth/me", headers=auth_headers).json()["id"]
    events = _events(capsys)
    assert [e["event"] for e in events] == ["onboarding_completed", "onboarding_skipped"]
    assert events[0]["step"] == 12
    assert events[0]["replay"] is False
    assert events[0]["user_id"] == user_id
    assert events[1]["step"] == 3
    assert events[1]["replay"] is True


def test_rejected_onboarding_emits_nothing(client, auth_headers, capsys):
    capsys.readouterr()
    resp = client.post("/auth/me/onboarding", json={"outcome": "abandoned", "step": 1}, headers=auth_headers)
    assert resp.status_code == 422
    assert _names(capsys) == []
