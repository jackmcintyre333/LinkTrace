"""Backdating, editing and deleting interactions; follow-ups only for connected
people; first interaction on becoming connected; import batch options."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.services.reminder import add_months


def _at(value: str | None) -> datetime | None:
    if value is None:
        return None
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _close_to_now(value: str | None) -> bool:
    return abs((_at(value) - datetime.now(UTC)).total_seconds()) < 60


def _create(client, headers, **fields) -> dict:
    response = client.post("/connections", headers=headers, json={"first_name": "Ada", **fields})
    assert response.status_code == 201, response.text
    return response.json()


def _get(client, headers, connection_id) -> dict:
    return client.get(f"/connections/{connection_id}", headers=headers).json()


def _history(client, headers, connection_id) -> list[dict]:
    return client.get(f"/connections/{connection_id}/interactions", headers=headers).json()


def _log(client, headers, connection_id, when: datetime | None = None, **fields):
    body = {"interaction_type": "call", **fields}
    if when is not None:
        body["interaction_date"] = when.isoformat()
    return client.post(f"/connections/{connection_id}/interactions", headers=headers, json=body)


def _patch(client, headers, connection_id, interaction_id, **fields):
    return client.patch(f"/connections/{connection_id}/interactions/{interaction_id}", headers=headers, json=fields)


def _delete(client, headers, connection_id, interaction_id):
    return client.delete(f"/connections/{connection_id}/interactions/{interaction_id}", headers=headers)


# Fixed once so repeated calls in a test agree to the second.
_NOW = datetime.now(UTC).replace(microsecond=0)


def _days_ago(days: int) -> datetime:
    return _NOW - timedelta(days=days)


@pytest.fixture
def other_headers(client, auth_headers):
    client.post(
        "/auth/register",
        json={"email": "other@example.com", "password": "Securepass123!", "first_name": "O", "last_name": "T"},
    )
    login = client.post("/auth/login", json={"email": "other@example.com", "password": "Securepass123!"})
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


# --- Rule 1: backdating ------------------------------------------------------


def test_interactions_can_be_backdated(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    when = datetime(2019, 3, 4, 12, tzinfo=UTC)
    response = _log(client, auth_headers, connection["id"], when)
    assert response.status_code == 201
    assert _at(response.json()["interaction_date"]) == when


def test_future_interaction_dates_are_rejected(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    future = datetime.now(UTC) + timedelta(days=2)
    assert _log(client, auth_headers, connection["id"], future).status_code == 422
    # Within a day of slack, for time zones ahead of UTC, is fine.
    assert _log(client, auth_headers, connection["id"], datetime.now(UTC) + timedelta(hours=12)).status_code == 201

    entry = _log(client, auth_headers, connection["id"]).json()
    assert (
        _patch(client, auth_headers, connection["id"], entry["id"], interaction_date=future.isoformat()).status_code
        == 422
    )


# --- Rule 2: last contact ----------------------------------------------------


def test_last_contact_is_the_newest_interaction_not_the_newest_logged(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    assert connection["last_contacted_at"] is None

    newer = _log(client, auth_headers, connection["id"], _days_ago(5)).json()
    assert _at(_get(client, auth_headers, connection["id"])["last_contacted_at"]) == _days_ago(5)

    older = _log(client, auth_headers, connection["id"], _days_ago(30)).json()
    assert _at(_get(client, auth_headers, connection["id"])["last_contacted_at"]) == _days_ago(5)

    # Edit the older one to be the newest.
    _patch(client, auth_headers, connection["id"], older["id"], interaction_date=_days_ago(1).isoformat())
    assert _at(_get(client, auth_headers, connection["id"])["last_contacted_at"]) == _days_ago(1)

    # Delete it: back to the other one.
    assert _delete(client, auth_headers, connection["id"], older["id"]).status_code == 204
    assert _at(_get(client, auth_headers, connection["id"])["last_contacted_at"]) == _days_ago(5)

    # Delete the last one: no contact at all (status changes don't count).
    assert _delete(client, auth_headers, connection["id"], newer["id"]).status_code == 204
    assert _get(client, auth_headers, connection["id"])["last_contacted_at"] is None


# --- Rule 3: connected_on only moves earlier ---------------------------------


def test_connected_on_only_moves_earlier(client, auth_headers):
    connection = _create(client, auth_headers, status="connected", connected_on="2025-06-01")

    _log(client, auth_headers, connection["id"], datetime(2025, 8, 1, 12, tzinfo=UTC))
    assert _get(client, auth_headers, connection["id"])["connected_on"] == "2025-06-01"

    early = _log(client, auth_headers, connection["id"], datetime(2025, 3, 1, 12, tzinfo=UTC)).json()
    assert _get(client, auth_headers, connection["id"])["connected_on"] == "2025-03-01"

    _patch(client, auth_headers, connection["id"], early["id"], interaction_date="2025-01-10T12:00:00Z")
    assert _get(client, auth_headers, connection["id"])["connected_on"] == "2025-01-10"

    # Never later: not on edit to a later date, not on delete.
    _patch(client, auth_headers, connection["id"], early["id"], interaction_date="2025-09-10T12:00:00Z")
    assert _get(client, auth_headers, connection["id"])["connected_on"] == "2025-01-10"
    _delete(client, auth_headers, connection["id"], early["id"])
    assert _get(client, auth_headers, connection["id"])["connected_on"] == "2025-01-10"


def test_connected_on_ignores_interactions_of_not_connected_people(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    _log(client, auth_headers, connection["id"], _days_ago(10), set_connection_followup=False)
    refreshed = _get(client, auth_headers, connection["id"])
    assert refreshed["status"] == "pending" and refreshed["connected_on"] is None


# --- Rule 4: edit ------------------------------------------------------------


def test_edit_interaction_fields_without_touching_followup(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    entry = _log(client, auth_headers, connection["id"], message="hi").json()
    followup_before = _get(client, auth_headers, connection["id"])["next_followup_at"]

    response = _patch(
        client,
        auth_headers,
        connection["id"],
        entry["id"],
        interaction_type="meeting",
        outreach_method="Zoom",
        message="Coffee chat",
        interaction_date=_days_ago(3).isoformat(),
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["interaction_type"], body["outreach_method"], body["message"]) == ("meeting", "Zoom", "Coffee chat")
    assert _at(body["interaction_date"]) == _days_ago(3)
    assert body["followup_reminder_date"] == entry["followup_reminder_date"]
    assert _get(client, auth_headers, connection["id"])["next_followup_at"] == followup_before

    # Partial edit leaves the rest alone.
    partial = _patch(client, auth_headers, connection["id"], entry["id"], message=None).json()
    assert (partial["interaction_type"], partial["message"]) == ("meeting", None)


@pytest.mark.parametrize(
    "fields",
    [{"interaction_type": "status_change"}, {"interaction_type": None}, {"interaction_date": None}],
    ids=["system-type", "null-type", "null-date"],
)
def test_edit_rejects_bad_values(client, auth_headers, fields):
    connection = _create(client, auth_headers, status="connected")
    entry = _log(client, auth_headers, connection["id"]).json()
    assert _patch(client, auth_headers, connection["id"], entry["id"], **fields).status_code == 422


def test_system_entries_cannot_be_edited_or_deleted(client, auth_headers):
    connection = _create(client, auth_headers)
    system = _history(client, auth_headers, connection["id"])[0]
    assert system["interaction_type"] == "status_change"

    edit = _patch(client, auth_headers, connection["id"], system["id"], message="x")
    assert edit.status_code == 422
    assert "can't be edited" in edit.json()["detail"]
    delete = _delete(client, auth_headers, connection["id"], system["id"])
    assert delete.status_code == 422
    assert "can't be deleted" in delete.json()["detail"]


def test_other_users_interactions_are_404(client, auth_headers, other_headers):
    connection = _create(client, auth_headers, status="connected")
    entry = _log(client, auth_headers, connection["id"]).json()

    assert _patch(client, other_headers, connection["id"], entry["id"], message="x").status_code == 404
    assert _delete(client, other_headers, connection["id"], entry["id"]).status_code == 404
    # Right owner, wrong connection.
    second = _create(client, auth_headers, first_name="Bo")
    assert _patch(client, auth_headers, second["id"], entry["id"], message="x").status_code == 404
    assert len(_history(client, auth_headers, connection["id"])) == 2


# --- Rule 5: delete ----------------------------------------------------------


def test_deleting_the_connecting_interaction_keeps_connected(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    when = _days_ago(20)
    entry = _log(client, auth_headers, connection["id"], when).json()
    assert (entry["status_from"], entry["status_to"]) == ("pending", "connected")

    assert _delete(client, auth_headers, connection["id"], entry["id"]).status_code == 204

    refreshed = _get(client, auth_headers, connection["id"])
    assert refreshed["status"] == "connected"
    # Newest first: the "added" entry (now), then the backdated transition.
    history = _history(client, auth_headers, connection["id"])
    assert [(h["interaction_type"], h["status_from"], h["status_to"]) for h in history] == [
        ("status_change", None, "pending"),
        ("status_change", "pending", "connected"),
    ]
    assert _at(history[1]["interaction_date"]) == when
    assert history[1]["followup_reminder_date"] == entry["followup_reminder_date"]


# --- Rules 7 & 8: follow-up invariant, past follow-ups -----------------------


def test_followup_on_not_connected_person_is_rejected(client, auth_headers):
    soon = (datetime.now(UTC) + timedelta(days=7)).isoformat()
    for status in ("pending", "not_connected"):
        create = client.post(
            "/connections", headers=auth_headers, json={"first_name": "X", "status": status, "next_followup_at": soon}
        )
        assert create.status_code == 422

    pending = _create(client, auth_headers, status="pending")
    update = client.put(f"/connections/{pending['id']}", headers=auth_headers, json={"next_followup_at": soon})
    assert update.status_code == 422
    assert "connected" in update.json()["detail"]

    connected = _create(client, auth_headers, status="connected")
    leaving = client.put(
        f"/connections/{connected['id']}", headers=auth_headers, json={"status": "pending", "next_followup_at": soon}
    )
    assert leaving.status_code == 422
    assert _get(client, auth_headers, connected["id"])["status"] == "connected"  # nothing changed


def test_leaving_connected_clears_the_followup(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    assert connection["next_followup_at"] is not None
    updated = client.put(f"/connections/{connection['id']}", headers=auth_headers, json={"status": "not_connected"})
    assert updated.status_code == 200
    assert updated.json()["next_followup_at"] is None
    assert _history(client, auth_headers, connection["id"])[0]["followup_reminder_date"] is None


def test_logging_still_connects_and_may_set_a_followup(client, auth_headers):
    connection = _create(client, auth_headers, status="not_connected")
    assert connection["next_followup_at"] is None
    soon = datetime.now(UTC) + timedelta(days=30)
    _log(client, auth_headers, connection["id"], followup_reminder_date=soon.isoformat())
    refreshed = _get(client, auth_headers, connection["id"])
    assert refreshed["status"] == "connected"
    assert _at(refreshed["next_followup_at"]) == soon


def test_past_followups_are_stored_as_now(client, auth_headers):
    past = (datetime.now(UTC) - timedelta(days=40)).isoformat()

    created = _create(client, auth_headers, status="connected", next_followup_at=past)
    assert _close_to_now(created["next_followup_at"])

    updated = client.put(f"/connections/{created['id']}", headers=auth_headers, json={"next_followup_at": past})
    assert _close_to_now(updated.json()["next_followup_at"])

    logged = _log(client, auth_headers, created["id"], followup_reminder_date=past).json()
    assert _close_to_now(logged["followup_reminder_date"])

    first = _create(
        client,
        auth_headers,
        first_name="Bo",
        status="connected",
        next_followup_at=past,
        first_interaction={"interaction_type": "email"},
    )
    assert _close_to_now(first["next_followup_at"])


def test_default_followup_for_an_old_interaction_is_due_now(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    entry = _log(client, auth_headers, connection["id"], _days_ago(400)).json()
    assert _close_to_now(entry["followup_reminder_date"])


def test_past_followup_stored_as_now_is_emailed_on_next_worker_run(client, auth_headers):
    """The worker only emails follow-ups due at/after email confirmation."""
    from app.api import deps
    from app.models.user import User
    from app.workers.reminders import enqueue_due

    with deps._session_factory() as db:
        user = db.query(User).one()
        user.email_notifications_enabled = True
        user.email_notifications_confirmed_at = datetime.now(UTC) - timedelta(minutes=5)
        db.commit()

    past = (datetime.now(UTC) - timedelta(days=90)).isoformat()
    _create(client, auth_headers, status="connected", next_followup_at=past)
    with deps._session_factory() as db:
        assert enqueue_due(db, datetime.now(UTC) + timedelta(seconds=1)) == 1


# --- Rule 9: first interaction -----------------------------------------------


def test_first_interaction_on_create(client, auth_headers):
    when = datetime(2025, 2, 3, 15, tzinfo=UTC)
    soon = datetime.now(UTC) + timedelta(days=60)
    connection = _create(
        client,
        auth_headers,
        status="connected",
        connected_on="2020-01-01",  # the interaction date wins
        next_followup_at=soon.isoformat(),
        first_interaction={
            "interaction_type": "meeting",
            "outreach_method": "Conference",
            "message": "Met at PyCon",
            "interaction_date": when.isoformat(),
        },
    )
    assert connection["connected_on"] == "2025-02-03"
    assert _at(connection["last_contacted_at"]) == when
    assert _at(connection["next_followup_at"]) == soon

    history = _history(client, auth_headers, connection["id"])
    assert len(history) == 1  # no separate "added" entry
    entry = history[0]
    assert (entry["interaction_type"], entry["outreach_method"], entry["message"]) == (
        "meeting",
        "Conference",
        "Met at PyCon",
    )
    assert (entry["status_from"], entry["status_to"]) == (None, "connected")
    assert _at(entry["followup_reminder_date"]) == soon


def test_first_interaction_on_create_defaults_followup_from_its_date(client, auth_headers):
    connection = _create(
        client,
        auth_headers,
        status="connected",
        first_interaction={"interaction_type": "call", "interaction_date": _days_ago(10).isoformat()},
    )
    assert _at(connection["next_followup_at"]) == add_months(_days_ago(10), 6)


def test_first_interaction_needs_connected(client, auth_headers):
    first = {"interaction_type": "call"}
    create = client.post(
        "/connections", headers=auth_headers, json={"first_name": "X", "status": "pending", "first_interaction": first}
    )
    assert create.status_code == 422

    pending = _create(client, auth_headers, status="pending")
    update = client.put(f"/connections/{pending['id']}", headers=auth_headers, json={"first_interaction": first})
    assert update.status_code == 422
    assert len(_history(client, auth_headers, pending["id"])) == 1

    bad_type = client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "X", "status": "connected", "first_interaction": {"interaction_type": "status_change"}},
    )
    assert bad_type.status_code == 422


def test_first_interaction_on_update(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    when = _days_ago(15)
    soon = datetime.now(UTC) + timedelta(days=90)
    response = client.put(
        f"/connections/{connection['id']}",
        headers=auth_headers,
        json={
            "status": "connected",
            "next_followup_at": soon.isoformat(),
            "first_interaction": {"interaction_type": "linkedin", "interaction_date": when.isoformat()},
        },
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["status"] == "connected"
    assert updated["connected_on"] == when.date().isoformat()
    assert _at(updated["last_contacted_at"]) == when
    assert _at(updated["next_followup_at"]) == soon

    history = _history(client, auth_headers, connection["id"])
    # Newest first: the "added" entry (now), then the backdated interaction.
    assert [(h["interaction_type"], h["status_from"], h["status_to"]) for h in history] == [
        ("status_change", None, "pending"),
        ("linkedin", "pending", "connected"),
    ]


def test_first_interaction_on_update_with_no_reminder(client, auth_headers):
    connection = _create(client, auth_headers, status="not_connected")
    updated = client.put(
        f"/connections/{connection['id']}",
        headers=auth_headers,
        json={"status": "connected", "next_followup_at": None, "first_interaction": {"interaction_type": "email"}},
    ).json()
    assert updated["next_followup_at"] is None
    assert _close_to_now(updated["last_contacted_at"])


# --- Rule 10: import ---------------------------------------------------------


def _commit(client, headers, rows, **options):
    response = client.post(
        "/connections/import",
        headers=headers,
        json={"rows": rows, "default_date": "2025-09-01", **options},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_import_connected_detection_and_conflicts(client, auth_headers):
    rows = [
        {"row_number": 2, "first_name": "Dated", "connected_at": "2025-01-05"},  # unknown + date -> connected
        {"row_number": 3, "first_name": "Said", "status": "connected"},
        {"row_number": 4, "first_name": "Blank"},  # unknown, no date -> not connected
        {"row_number": 5, "first_name": "Clash", "status": "pending", "connected_at": "2025-01-05"},
        {"row_number": 6, "first_name": "Clash2", "status": "not_connected", "connected_at": "2025-01-05"},
    ]
    result = _commit(client, auth_headers, rows)
    outcomes = {r["row_number"]: r for r in result["results"]}
    assert [outcomes[n]["outcome"] for n in (2, 3, 4, 5, 6)] == ["created", "created", "created", "failed", "failed"]
    assert "status says Pending" in outcomes[5]["message"]
    assert "status says Not connected" in outcomes[6]["message"]

    people = {c["first_name"]: c for c in client.get("/connections", headers=auth_headers).json()}
    assert people["Dated"]["status"] == "connected"
    assert people["Dated"]["connected_on"] == "2025-01-05"
    assert people["Said"]["status"] == "connected"
    assert people["Said"]["connected_on"] == "2025-09-01"
    blank = people["Blank"]
    assert blank["status"] == "unknown" and blank["next_followup_at"] is None
    assert [h["interaction_type"] for h in _history(client, auth_headers, blank["id"])] == ["status_change"]


def test_import_preview_flags_date_status_conflict(client, auth_headers):
    csv = b"Name,Status,Date Connected\nAda Lovelace,Pending,2025-01-05\nGrace Hopper,,2025-01-05\n"
    rows = client.post("/connections/import/preview", headers=auth_headers, files={"file": ("s.csv", csv)}).json()[
        "rows"
    ]
    assert [i["level"] for i in rows[0]["issues"]] == ["error"]
    assert rows[1]["issues"] == [] and rows[1]["status"] == "connected"


def test_import_interaction_type_batch_and_override(client, auth_headers):
    rows = [
        {"row_number": 2, "first_name": "Batch", "status": "connected"},
        {"row_number": 3, "first_name": "Override", "status": "connected", "interaction_type": "meeting"},
        {"row_number": 4, "first_name": "Pending", "status": "pending", "interaction_type": "meeting"},
    ]
    _commit(client, auth_headers, rows, interaction_type="email", followup_months=None)
    people = {c["first_name"]: c for c in client.get("/connections", headers=auth_headers).json()}

    batch = _history(client, auth_headers, people["Batch"]["id"])
    assert [(h["interaction_type"], h["outreach_method"]) for h in batch] == [("email", "Imported")]
    assert people["Batch"]["next_followup_at"] is None  # followup_months=None
    override = _history(client, auth_headers, people["Override"]["id"])
    assert [h["interaction_type"] for h in override] == ["meeting"]
    pending = people["Pending"]
    assert pending["next_followup_at"] is None and pending["last_contacted_at"] is None
    assert [h["interaction_type"] for h in _history(client, auth_headers, pending["id"])] == ["status_change"]


def test_import_followup_counts_from_connected_date(client, auth_headers):
    recent = (date.today() - timedelta(days=10)).isoformat()
    rows = [
        {"row_number": 2, "first_name": "Recent", "status": "connected", "connected_at": recent},
        {"row_number": 3, "first_name": "Old", "status": "connected", "connected_at": "2020-01-15"},
    ]
    _commit(client, auth_headers, rows, followup_months=3)
    people = {c["first_name"]: c for c in client.get("/connections", headers=auth_headers).json()}

    followup = _at(people["Recent"]["next_followup_at"])
    connected = _at(people["Recent"]["last_contacted_at"])
    assert 89 <= (followup - connected).days <= 92
    assert _close_to_now(people["Old"]["next_followup_at"])  # past -> now


@pytest.mark.parametrize("zone", ["America/Los_Angeles", "Pacific/Auckland"])
def test_import_keeps_dates_on_that_day_in_the_users_time_zone(client, auth_headers, zone):
    headers = {**auth_headers, "X-Time-Zone": zone}
    rows = [
        {"row_number": 2, "first_name": "Dated", "status": "connected", "connected_at": "2026-01-05"},
        {"row_number": 3, "first_name": "Default", "status": "connected"},
    ]
    _commit(client, headers, rows, default_date="2026-01-07")
    people = {c["first_name"]: c for c in client.get("/connections", headers=headers).json()}
    for name, day in (("Dated", date(2026, 1, 5)), ("Default", date(2026, 1, 7))):
        assert people[name]["connected_on"] == day.isoformat()
        assert _at(people[name]["last_contacted_at"]).astimezone(ZoneInfo(zone)).date() == day


@pytest.mark.parametrize("months", [2, 0, 24])
def test_import_followup_months_must_be_an_allowed_value(client, auth_headers, months):
    response = client.post(
        "/connections/import",
        headers=auth_headers,
        json={"rows": [], "default_date": "2025-09-01", "followup_months": months},
    )
    assert response.status_code == 422


# --- Iteration 2 -------------------------------------------------------------


def test_older_interaction_leaves_the_followup_alone(client, auth_headers):
    connection = _create(client, auth_headers, status="connected")
    _log(client, auth_headers, connection["id"], _days_ago(2))
    followup = _get(client, auth_headers, connection["id"])["next_followup_at"]
    soon = (datetime.now(UTC) + timedelta(days=20)).isoformat()

    for fields in ({}, {"followup_reminder_date": soon}, {"clear_followup": True}):
        entry = _log(client, auth_headers, connection["id"], _days_ago(10), **fields).json()
        assert entry["followup_reminder_date"] is None
        assert _get(client, auth_headers, connection["id"])["next_followup_at"] == followup

    # Same day as the latest one is not older: it reschedules. Midnight, not an
    # hour earlier, which is the day before when this runs just after 00:00 UTC.
    same_day = _days_ago(2).replace(hour=0, minute=0, second=0)
    _log(client, auth_headers, connection["id"], same_day, followup_reminder_date=soon)
    assert _at(_get(client, auth_headers, connection["id"])["next_followup_at"]) == _at(soon)


@pytest.mark.parametrize(
    ("zone", "latest_hour", "same_day_hour"),
    [
        ("America/New_York", 20, 12),  # 8pm is already the next day in UTC
        ("Pacific/Auckland", 14, 9),  # 9am is still the previous day in UTC
    ],
)
def test_same_day_is_judged_in_the_users_time_zone(client, auth_headers, zone, latest_hour, same_day_hour):
    headers = {**auth_headers, "X-Time-Zone": zone}
    day = _days_ago(5).replace(tzinfo=ZoneInfo(zone), minute=0, second=0)
    latest, same_day = day.replace(hour=latest_hour), day.replace(hour=same_day_hour)
    assert latest.astimezone(UTC).date() != same_day.astimezone(UTC).date()
    soon = (datetime.now(UTC) + timedelta(days=20)).isoformat()

    connection = _create(client, headers, status="connected")
    _log(client, headers, connection["id"], latest.astimezone(UTC))
    _log(client, headers, connection["id"], same_day.astimezone(UTC), followup_reminder_date=soon)
    assert _at(_get(client, headers, connection["id"])["next_followup_at"]) == _at(soon)

    # The day before is still older: the follow-up stays.
    later = (datetime.now(UTC) + timedelta(days=40)).isoformat()
    day_before = (same_day - timedelta(days=1)).astimezone(UTC)
    _log(client, headers, connection["id"], day_before, followup_reminder_date=later)
    assert _at(_get(client, headers, connection["id"])["next_followup_at"]) == _at(soon)


def _zone_on_another_day() -> str:
    """A time zone where it isn't the UTC date right now, whatever the time."""
    return "Etc/GMT+12" if datetime.now(UTC).hour < 12 else "Pacific/Kiritimati"


@pytest.mark.parametrize("how", ["create", "create_with_interaction", "update", "log"])
def test_connected_now_is_today_in_the_users_time_zone(client, auth_headers, how):
    zone = _zone_on_another_day()
    headers = {**auth_headers, "X-Time-Zone": zone}
    if how == "create":
        connection = _create(client, headers, status="connected")
    elif how == "create_with_interaction":
        connection = _create(client, headers, status="connected", first_interaction={"interaction_type": "call"})
    else:
        connection = _create(client, headers, status="pending")
        if how == "update":
            client.put(f"/connections/{connection['id']}", headers=headers, json={"status": "connected"})
        else:
            _log(client, headers, connection["id"])
    today = datetime.now(ZoneInfo(zone)).date()
    assert today != datetime.now(UTC).date()
    assert _get(client, headers, connection["id"])["connected_on"] == today.isoformat()


@pytest.mark.parametrize("zone", ["America/Los_Angeles", "Pacific/Auckland"])
def test_connected_date_stays_on_that_day_in_the_history(client, auth_headers, zone):
    headers = {**auth_headers, "X-Time-Zone": zone}
    connection = _create(client, headers, status="connected", connected_on="2026-01-05")
    entry = client.get(f"/connections/{connection['id']}/interactions", headers=headers).json()[0]
    assert _at(entry["interaction_date"]).astimezone(ZoneInfo(zone)).date() == date(2026, 1, 5)


@pytest.mark.parametrize("zone", ["Not/AZone", "../../etc/passwd", "America", ""])
def test_unknown_time_zone_falls_back_to_utc(client, auth_headers, zone):
    connection = _create(client, {**auth_headers, "X-Time-Zone": zone}, status="connected", connected_on="2026-01-05")
    entry = client.get(f"/connections/{connection['id']}/interactions", headers=auth_headers).json()[0]
    assert _at(entry["interaction_date"]) == datetime(2026, 1, 5, 12, tzinfo=UTC)


def test_older_interaction_still_connects_and_moves_connected_on(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    _log(client, auth_headers, connection["id"], _days_ago(3), set_connection_followup=False)
    entry = _log(client, auth_headers, connection["id"], _days_ago(30)).json()
    assert (entry["status_from"], entry["status_to"]) == ("pending", "connected")
    refreshed = _get(client, auth_headers, connection["id"])
    assert refreshed["status"] == "connected"
    assert refreshed["connected_on"] == _days_ago(30).date().isoformat()
    assert refreshed["next_followup_at"] is None


def test_add_months_is_calendar_months_clamped_to_month_end():
    assert add_months(datetime(2025, 8, 31, 9, tzinfo=UTC), 6) == datetime(2026, 2, 28, 9, tzinfo=UTC)
    assert add_months(datetime(2023, 11, 30, tzinfo=UTC), 3) == datetime(2024, 2, 29, tzinfo=UTC)
    assert add_months(datetime(2025, 1, 15, tzinfo=UTC), 12) == datetime(2026, 1, 15, tzinfo=UTC)


def _noon(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, 12, tzinfo=UTC)


def test_connected_without_interaction_counts_from_connected_date(client, auth_headers):
    recent = date.today() - timedelta(days=20)
    created = _create(client, auth_headers, status="connected", connected_on=recent.isoformat())
    assert _at(created["next_followup_at"]) == add_months(_noon(recent), 6)
    old = _create(client, auth_headers, first_name="Bo", status="connected", connected_on="2024-01-01")
    assert _close_to_now(old["next_followup_at"])  # past -> due now

    pending = _create(client, auth_headers, first_name="Cy", status="pending")
    updated = client.put(
        f"/connections/{pending['id']}",
        headers=auth_headers,
        json={"status": "connected", "connected_on": recent.isoformat()},
    ).json()
    assert _at(updated["next_followup_at"]) == add_months(_noon(recent), 6)


def test_connected_marker_matches_user_supplied_connected_on(client, auth_headers):
    created = _create(client, auth_headers, status="connected", connected_on="2025-10-15")
    assert _at(_history(client, auth_headers, created["id"])[0]["interaction_date"]) == _noon(date(2025, 10, 15))

    # Review walkthrough / gaps form: status switched with a connected date.
    pending = _create(client, auth_headers, first_name="Ulf")
    client.put(
        f"/connections/{pending['id']}",
        headers=auth_headers,
        json={"status": "connected", "connected_on": "2025-10-15", "next_followup_at": None},
    )
    history = _history(client, auth_headers, pending["id"])
    marker = next(h for h in history if h["status_to"] == "connected")
    assert _at(marker["interaction_date"]) == _noon(date(2025, 10, 15))
    assert _get(client, auth_headers, pending["id"])["connected_on"] == "2025-10-15"

    # No connected date given: it's today and the marker is now.
    other = _create(client, auth_headers, first_name="Vi", status="pending")
    client.put(f"/connections/{other['id']}", headers=auth_headers, json={"status": "connected"})
    assert _close_to_now(_history(client, auth_headers, other["id"])[0]["interaction_date"])


def test_deleting_connecting_interaction_dates_marker_at_earlier_connected_on(client, auth_headers):
    connection = _create(client, auth_headers, status="pending")
    connecting = _log(client, auth_headers, connection["id"], _days_ago(5)).json()
    _log(client, auth_headers, connection["id"], datetime(2025, 8, 1, 15, tzinfo=UTC))  # connected_on -> Aug 1
    assert _get(client, auth_headers, connection["id"])["connected_on"] == "2025-08-01"

    assert _delete(client, auth_headers, connection["id"], connecting["id"]).status_code == 204
    marker = next(h for h in _history(client, auth_headers, connection["id"]) if h["status_to"] == "connected")
    assert marker["interaction_type"] == "status_change"
    assert _at(marker["interaction_date"]) == _noon(date(2025, 8, 1))


def test_import_not_connected_rows_are_added_now(client, auth_headers):
    rows = [{"row_number": 2, "first_name": "Nora", "status": "not_connected"}]
    _commit(client, auth_headers, rows)  # default_date 2025-09-01 applies to connected rows only
    nora = client.get("/connections", headers=auth_headers).json()[0]
    history = _history(client, auth_headers, nora["id"])
    assert len(history) == 1 and _close_to_now(history[0]["interaction_date"])
