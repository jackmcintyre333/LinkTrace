"""GET /connections/export.csv: everything you added, in a sheet the importer reads back."""

import csv
import io
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.api import deps
from app.config import settings
from app.models.user import User


def _rows(resp) -> list[list[str]]:
    return list(csv.reader(io.StringIO(resp.content.decode("utf-8-sig"))))


def _add(client, headers, **fields):
    resp = client.post("/connections", json={"status": "pending", **fields}, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_export_csv_has_header_and_rows(client, auth_headers):
    _add(client, auth_headers, first_name="Ada", last_name="Lovelace", company="Analytical Engines")
    _add(client, auth_headers, first_name="Grace", last_name="Hopper", email="grace@example.com")
    resp = client.get("/connections/export.csv", headers=auth_headers)
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/csv")
    assert 'filename="linktrace-people.csv"' in resp.headers["content-disposition"]
    header, *rows = _rows(resp)
    assert header == [
        "First name", "Last name", "Email", "Phone", "Company", "Job title",
        "LinkedIn", "Status", "Date connected", "Next follow-up", "Notes", "Timeline",
    ]  # fmt: skip
    assert sorted(r[0] for r in rows) == ["Ada", "Grace"]


def test_export_csv_roundtrip(client, auth_headers):
    _add(client, auth_headers, first_name="Ada", last_name="Lovelace", company="Analytical Engines")
    _add(client, auth_headers, first_name="Grace", last_name="Hopper", email="grace@example.com")
    exported = client.get("/connections/export.csv", headers=auth_headers).content
    files = {"file": ("linktrace-people.csv", exported, "text/csv")}
    preview = client.post("/connections/import/preview", files=files, headers=auth_headers).json()
    assert preview["mapping"] == [
        "first_name", "last_name", "email", "phone_number", "company", "job_title",
        "linkedin_url", "status", "connected_at", "extra", "notes", "extra",
    ]  # fmt: skip
    assert len(preview["rows"]) == 2


def test_export_only_own_rows(client, auth_headers):
    _add(client, auth_headers, first_name="Ada")
    client.post("/auth/register", json={"email": "other@example.com", "password": "Securepass123!"})
    token = client.post("/auth/login", json={"email": "other@example.com", "password": "Securepass123!"}).json()
    other = {"Authorization": f"Bearer {token['access_token']}"}
    _add(client, other, first_name="Mallory")
    header, *rows = _rows(client.get("/connections/export.csv", headers=auth_headers))
    assert [r[0] for r in rows] == ["Ada"]


def test_export_skips_deleted(client, auth_headers):
    gone = _add(client, auth_headers, first_name="Gone")
    _add(client, auth_headers, first_name="Kept")
    client.delete(f"/connections/{gone['id']}", headers=auth_headers)
    header, *rows = _rows(client.get("/connections/export.csv", headers=auth_headers))
    assert [r[0] for r in rows] == ["Kept"]


def test_export_neutralises_formulas(client, auth_headers):
    """A cell starting with = or @ must not run as a formula when the sheet is opened."""
    _add(client, auth_headers, first_name='=HYPERLINK("http://evil")', phone_number="+1 555 0100")
    header, row = _rows(client.get("/connections/export.csv", headers=auth_headers))
    assert row[0].startswith("'=")
    assert row[3] == "+1 555 0100"  # phone numbers stay as they are


def test_export_allowed_when_canceled(client, auth_headers, monkeypatch):
    for name, value in {
        "stripe_secret_key": "sk_test_x",
        "stripe_webhook_secret": "whsec_x",
        "stripe_price_founding": "price_f",
        "stripe_price_standard": "price_s",
    }.items():
        monkeypatch.setattr(settings, name, value)
    assert (
        client.post("/connections", json={"first_name": "X", "status": "pending"}, headers=auth_headers).status_code
        == 402
    )
    with deps._session_factory() as db:
        db.scalar(select(User).where(User.email == "user@example.com")).subscription_status = "canceled"
        db.commit()
    assert client.get("/connections/export.csv", headers=auth_headers).status_code == 200


def test_export_requires_auth(client):
    assert client.get("/connections/export.csv").status_code in (401, 403)


def test_export_includes_timeline(client, auth_headers):
    person = _add(client, auth_headers, first_name="Ada")
    resp = client.post(
        f"/connections/{person['id']}/interactions",
        json={
            "interaction_type": "call",
            "message": "Talked about engines",
            "interaction_date": "2026-03-04T12:00:00Z",
        },
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    header, row = _rows(client.get("/connections/export.csv", headers=auth_headers))
    assert header[-1] == "Timeline"
    timeline = row[-1]
    assert "2026-03-04" in timeline
    assert "Talked about engines" in timeline


@pytest.mark.parametrize(
    ("zone", "day_shift"),
    [(None, 0), ("America/New_York", -1), ("Pacific/Kiritimati", 0)],
)
def test_export_dates_are_the_users_days(client, auth_headers, zone, day_shift):
    # 1am UTC is still the evening before in New York.
    called = (datetime.now(UTC) - timedelta(days=30)).replace(hour=1)
    followup = called + timedelta(days=90)
    headers = {**auth_headers, "X-Time-Zone": zone} if zone else auth_headers
    _add(
        client,
        headers,
        first_name="Ada",
        status="connected",
        next_followup_at=followup.isoformat(),
        first_interaction={"interaction_type": "call", "interaction_date": called.isoformat()},
    )
    header, row = _rows(client.get("/connections/export.csv", headers=headers))
    called_day, followup_day = (str(d.date() + timedelta(days=day_shift)) for d in (called, followup))
    assert row[header.index("Timeline")].startswith(f"{called_day} call")
    assert row[header.index("Date connected")] == called_day
    assert row[header.index("Next follow-up")] == followup_day
