"""Per-connection follow-up dates: custom dates, limits, and no reminder."""

from datetime import UTC, datetime, timedelta

import pytest


def _at(value: str | None) -> datetime | None:
    if value is None:
        return None
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _create(client, auth_headers, **fields) -> dict:
    response = client.post("/connections", headers=auth_headers, json={"first_name": "Ada", **fields})
    assert response.status_code == 201, response.text
    return response.json()


def _log(client, auth_headers, connection_id, **fields):
    return client.post(
        f"/connections/{connection_id}/interactions",
        headers=auth_headers,
        json={"interaction_type": "call", **fields},
    )


@pytest.mark.parametrize(
    "offset",
    [timedelta(days=-1), timedelta(seconds=-1), timedelta(days=732)],
    ids=["yesterday", "just-past", "over-two-years"],
)
def test_out_of_range_followups_are_rejected(client, auth_headers, offset):
    when = (datetime.now(UTC) + offset).isoformat()
    connection = _create(client, auth_headers, status="connected")

    create = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Bo", "status": "connected", "next_followup_at": when},
    )
    update = client.put(f"/connections/{connection['id']}", headers=auth_headers, json={"next_followup_at": when})
    interaction = _log(client, auth_headers, connection["id"], followup_reminder_date=when)

    assert (create.status_code, update.status_code, interaction.status_code) == (422, 422, 422)


def test_two_years_ahead_is_allowed(client, auth_headers):
    when = datetime.now(UTC) + timedelta(days=730, hours=12)
    connection = _create(client, auth_headers, status="connected", next_followup_at=when.isoformat())
    assert _at(connection["next_followup_at"]) == when


def test_custom_date_on_create(client, auth_headers):
    when = datetime.now(UTC) + timedelta(days=7)
    connection = _create(client, auth_headers, status="connected", next_followup_at=when.isoformat())
    assert _at(connection["next_followup_at"]) == when


def test_no_reminder_on_create(client, auth_headers):
    connection = _create(client, auth_headers, status="connected", next_followup_at=None)
    assert connection["next_followup_at"] is None


def test_omitted_followup_still_defaults_to_180_days(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    expected = datetime.now(UTC) + timedelta(days=180)
    assert abs((_at(connection["next_followup_at"]) - expected).total_seconds()) < 60


def test_status_change_with_explicit_null_means_no_reminder(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    response = client.put(
        f"/connections/{connection['id']}",
        headers=auth_headers,
        json={"status": "connected", "next_followup_at": None},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "connected"
    assert response.json()["next_followup_at"] is None


def test_status_change_with_custom_date(client, auth_headers):
    when = datetime.now(UTC) + timedelta(days=90)
    connection = _create(client, auth_headers, status="pending")
    response = client.put(
        f"/connections/{connection['id']}",
        headers=auth_headers,
        json={"status": "connected", "next_followup_at": when.isoformat()},
    )
    assert _at(response.json()["next_followup_at"]) == when


def test_reschedule_and_remove_on_update(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    when = datetime.now(UTC) + timedelta(days=30)

    rescheduled = client.put(
        f"/connections/{connection['id']}", headers=auth_headers, json={"next_followup_at": when.isoformat()}
    )
    assert _at(rescheduled.json()["next_followup_at"]) == when

    removed = client.put(f"/connections/{connection['id']}", headers=auth_headers, json={"next_followup_at": None})
    assert removed.json()["next_followup_at"] is None


def test_interaction_with_custom_date(client, auth_headers):
    when = datetime.now(UTC) + timedelta(days=14)
    connection = _create(client, auth_headers, status="pending")

    response = _log(client, auth_headers, connection["id"], followup_reminder_date=when.isoformat())
    assert response.status_code == 201
    assert _at(response.json()["followup_reminder_date"]) == when

    refreshed = client.get(f"/connections/{connection['id']}", headers=auth_headers).json()
    assert _at(refreshed["next_followup_at"]) == when
    assert refreshed["status"] == "connected"


def test_interaction_with_clear_followup(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    assert connection["next_followup_at"] is not None

    response = _log(client, auth_headers, connection["id"], clear_followup=True)
    assert response.status_code == 201
    assert response.json()["followup_reminder_date"] is None

    refreshed = client.get(f"/connections/{connection['id']}", headers=auth_headers).json()
    assert refreshed["next_followup_at"] is None
    assert refreshed["last_contacted_at"] is not None


@pytest.mark.parametrize(
    "fields",
    [
        {"followup_reminder_date": (datetime.now(UTC) + timedelta(days=7)).isoformat()},
        {"set_connection_followup": False},
    ],
    ids=["with-date", "without-set-followup"],
)
def test_clear_followup_conflicts_are_rejected(client, auth_headers, fields):
    connection = _create(client, auth_headers, status="connected")
    response = _log(client, auth_headers, connection["id"], clear_followup=True, **fields)
    assert response.status_code == 422
