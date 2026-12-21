import io
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from openpyxl import Workbook

from app.models.enums import ConnectionStatus
from app.services.spreadsheet_import import (
    field_for_header,
    parse_date,
    parse_status,
    split_name,
)

FIXTURE = Path(__file__).parent / "fixtures" / "sample_connections.csv"


def _when(iso: str) -> datetime:
    value = datetime.fromisoformat(iso)
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _preview(client, auth_headers, content: bytes | None = None, filename="sheet.csv"):
    content = FIXTURE.read_bytes() if content is None else content
    return client.post(
        "/connections/import/preview",
        headers=auth_headers,
        files={"file": (filename, content)},
    )


def _importable(rows):
    """What the UI ticks by default: rows with no errors and no duplicate."""
    return [r for r in rows if r["duplicate_of"] is None and not any(i["level"] == "error" for i in r["issues"])]


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("Ada Lovelace", ("Ada", "Lovelace", False)),
        ("Owen L.", ("Owen", "L.", False)),
        ("Mary Ann Smith", ("Mary", "Ann Smith", False)),
        ("Nick Giannotti, SHRM-CP", ("Nick", "Giannotti", False)),
        ("Alan Turing, PhD", ("Alan", "Turing", False)),
        ("Giannotti, Nick", ("Nick", "Giannotti", False)),
        ("Uncle Paul", ("Uncle Paul", None, True)),
        ("Tusa's Dad", ("Tusa's Dad", None, True)),
        ("Kelly - Family", ("Kelly - Family", None, True)),
        ("Cher", ("Cher", None, False)),
    ],
)
def test_split_name(value, expected):
    assert split_name(value) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("6/17/2026", date(2026, 6, 17)),
        ("June 18th, 2026", date(2026, 6, 18)),
        ("Sept 1, 2025", date(2025, 9, 1)),
        ("2026-06-17", date(2026, 6, 17)),
        ("2026-06-17 00:00:00", date(2026, 6, 17)),
        ("someday", None),
    ],
)
def test_parse_date(value, expected):
    assert parse_date(value) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("Connected", (ConnectionStatus.CONNECTED, None, True)),
        ("Reached Out To", (ConnectionStatus.PENDING, None, True)),
        ("Not Connected", (ConnectionStatus.NOT_CONNECTED, None, True)),
        ("not_connected", (ConnectionStatus.NOT_CONNECTED, None, True)),
        ("Family", (ConnectionStatus.CONNECTED, "Family", True)),
        ("Maybe", (ConnectionStatus.UNKNOWN, None, False)),
    ],
)
def test_parse_status(value, expected):
    assert parse_status(value) == expected


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("Name", "name"),
        ("Company", "company"),
        ("Company Name", "company"),
        ("Contact email", "email"),
        ("Contact Linkedin", "linkedin_url"),
        ("Date Connected", "connected_at"),
        ("LinkedIn Connected", "status"),
        ("Comments", "notes"),
        ("First Name", "first_name"),
        ("Surname", "last_name"),
        ("Last contacted", None),
        ("Favourite colour", None),
    ],
)
def test_field_for_header(header, expected):
    field = field_for_header(header)
    assert (field.value if field else None) == expected


def test_preview_guesses_mapping_and_cleans_rows(client, auth_headers):
    response = _preview(client, auth_headers)
    assert response.status_code == 200
    body = response.json()

    # The title row above the table is skipped.
    assert body["headers"][0] == "Name"
    assert body["mapping"] == [
        "name",
        "company",
        "email",
        "linkedin_url",
        "connected_at",
        "notes",
        "status",
        "notes",
    ]
    rows = {r["row_number"]: r for r in body["rows"]}
    assert set(rows) == {3, 4, 5, 6, 7, 8, 9, 10}

    ada = rows[3]
    assert (ada["first_name"], ada["last_name"]) == ("Ada", "Lovelace")
    assert ada["linkedin_url"] == "https://www.linkedin.com/in/ada-lovelace-123"
    assert ada["status"] == "connected"
    assert ada["source"] is None  # "How you met" is left for the user
    assert ada["connected_at"] == "2026-06-17"
    assert ada["notes_summary"] == ("Met at a meetup, very helpful\nNotes: https://docs.example.com/ada-notes")
    assert ada["issues"] == []

    uncle = rows[4]
    assert uncle["first_name"] == "Uncle Bob" and uncle["last_name"] is None
    assert uncle["status"] == "connected" and uncle["source"] == "Family"
    assert [i["field"] for i in uncle["issues"]] == ["first_name"]

    grace = rows[5]
    assert grace["email"] is None and grace["phone_number"] == "555-123-4567"
    assert grace["linkedin_url"] == "https://www.linkedin.com/in/grace-hopper"
    assert grace["status"] == "pending"
    assert grace["connected_at"] == "2026-06-18"
    # A connected date contradicts "pending": the user has to pick one.
    status_issues = [i for i in grace["issues"] if i["field"] == "status"]
    assert [i["level"] for i in status_issues] == ["error"]
    assert "status says Pending" in status_issues[0]["message"]

    alan = rows[6]
    assert (alan["first_name"], alan["last_name"]) == ("Alan", "Turing")
    assert alan["linkedin_url"] == "https://www.linkedin.com/in/ACoAAExampleInternalId"
    assert [i["level"] for i in alan["issues"]] == ["warning"]

    assert rows[7]["status"] == "unknown"
    assert {i["field"] for i in rows[7]["issues"]} == {"first_name", "status"}

    assert rows[8]["duplicate_of"] == "Same person as row 3 of this sheet."
    assert any(i["level"] == "error" for i in rows[9]["issues"])

    linus = rows[10]
    assert linus["status"] == "unknown"  # blank in the sheet
    assert {(i["field"], i["level"]) for i in linus["issues"]} == {
        ("email", "error"),
        ("connected_at", "warning"),
    }


def test_preview_flags_existing_connections(client, auth_headers):
    client.post(
        "/connections",
        headers=auth_headers,
        json={"first_name": "Alan", "linkedin_url": "https://www.linkedin.com/in/ACoAAExampleInternalId/"},
    )
    rows = {r["row_number"]: r for r in _preview(client, auth_headers).json()["rows"]}
    assert rows[6]["duplicate_of"] == "Already in your connections as Alan."


def _due(expected: datetime) -> datetime:
    """Follow-ups that have already passed are stored as due now."""
    return max(expected, datetime.now(UTC))


def test_commit_creates_rows_with_dates(client, auth_headers):
    rows = _importable(_preview(client, auth_headers).json()["rows"])
    default_day = date(2025, 9, 1)

    response = client.post(
        "/connections/import",
        headers=auth_headers,
        json={"rows": rows, "default_date": default_day.isoformat()},
    )
    assert response.status_code == 200
    result = response.json()
    # Ada, Uncle Bob, Alan, Pat's Dad (Grace has a date/status conflict).
    assert result["created"] == len(rows) == 4
    assert result["duplicates"] == result["failed"] == 0

    connections = {c["first_name"]: c for c in client.get("/connections", headers=auth_headers).json()}

    # A connected row is logged as one interaction on its connected date,
    # with the default 6-month follow-up counted from that date.
    ada = connections["Ada"]
    sheet_date = datetime(2026, 6, 17, 12, tzinfo=UTC)
    assert ada["connected_on"] == "2026-06-17"
    assert "connected_on" not in ada["missing_fields"]
    assert _when(ada["last_contacted_at"]) == sheet_date
    assert abs((_when(ada["next_followup_at"]) - _due(datetime(2026, 12, 17, 12, tzinfo=UTC))).total_seconds()) < 60
    history = client.get(f"/connections/{ada['id']}/interactions", headers=auth_headers).json()
    assert [
        (h["interaction_type"], h["outreach_method"], h["message"], h["status_from"], h["status_to"]) for h in history
    ] == [("linkedin", "Imported", None, None, "connected")]
    assert _when(history[0]["interaction_date"]) == sheet_date

    # Without a date, the default date is the connected date and the interaction date.
    uncle = connections["Uncle Bob"]
    default_at = datetime(2025, 9, 1, 12, tzinfo=UTC)
    assert uncle["connected_on"] == "2025-09-01"
    assert "connected_on" not in uncle["missing_fields"]
    assert _when(uncle["last_contacted_at"]) == default_at
    assert uncle["source"] == "Family"
    assert abs((_when(uncle["next_followup_at"]) - datetime.now(UTC)).total_seconds()) < 60  # past -> now
    history = client.get(f"/connections/{uncle['id']}/interactions", headers=auth_headers).json()
    assert [h["interaction_type"] for h in history] == ["linkedin"]
    assert _when(history[0]["interaction_date"]) == default_at

    # Not connected: no interaction, no follow-up.
    alan = connections["Alan"]
    assert alan["status"] == "not_connected"
    assert alan["next_followup_at"] is None and alan["last_contacted_at"] is None
    history = client.get(f"/connections/{alan['id']}/interactions", headers=auth_headers).json()
    assert [h["interaction_type"] for h in history] == ["status_change"]


def test_commit_rechecks_rows(client, auth_headers):
    rows = _importable(_preview(client, auth_headers).json()["rows"])
    first = client.post(
        "/connections/import",
        headers=auth_headers,
        json={"rows": rows[:1], "default_date": "2025-09-01"},
    )
    assert first.json()["created"] == 1

    edited = dict(rows[1], email="still not an email")
    response = client.post(
        "/connections/import",
        headers=auth_headers,
        json={"rows": [rows[0], edited], "default_date": "2025-09-01"},
    )
    outcomes = [(r["row_number"], r["outcome"]) for r in response.json()["results"]]
    assert outcomes == [(rows[0]["row_number"], "duplicate"), (rows[1]["row_number"], "failed")]


def test_remap_rereads_columns(client, auth_headers):
    body = _preview(client, auth_headers).json()
    mapping = ["ignore" if h == "Comments" else m for h, m in zip(body["headers"], body["mapping"])]
    response = client.post(
        "/connections/import/remap",
        headers=auth_headers,
        json={
            "headers": body["headers"],
            "cells": body["cells"],
            "row_numbers": body["row_numbers"],
            "mapping": mapping,
        },
    )
    assert response.status_code == 200
    ada = response.json()["rows"][0]
    # Notes is now the only notes column, so it goes in unlabelled.
    assert ada["notes_summary"] == "https://docs.example.com/ada-notes"


def test_preview_reads_xlsx(client, auth_headers):
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Name", "Company", "Phone", "Date Connected"])
    sheet.append(["Ada Lovelace", "Analytical Engines", 5551234567, datetime(2026, 6, 17)])
    buffer = io.BytesIO()
    workbook.save(buffer)

    response = _preview(client, auth_headers, buffer.getvalue(), "sheet.xlsx")
    assert response.status_code == 200
    row = response.json()["rows"][0]
    assert row["phone_number"] == "5551234567"
    assert row["connected_at"] == "2026-06-17"


@pytest.mark.parametrize(
    ("content", "filename", "message"),
    [
        (b"Name,Company\nAda,X\n", "sheet.txt", "Upload a .csv or .xlsx file."),
        (b"not a zip", "sheet.xlsx", "Couldn't read this .xlsx file."),
        (b"Name,Company\n" + b"Ada,X\n" * 1001, "sheet.csv", "limit is 1,000"),
        (b"x" * (5 * 1024 * 1024 + 1), "sheet.csv", "larger than 5 MB"),
    ],
    ids=["wrong-extension", "corrupt-xlsx", "too-many-rows", "too-large"],
)
def test_preview_rejects_bad_files(client, auth_headers, content, filename, message):
    response = _preview(client, auth_headers, content, filename)
    assert response.status_code == 400
    assert message in response.json()["detail"]


def _xlsx(build) -> bytes:
    workbook = Workbook()
    build(workbook.active)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _with_dimension(content: bytes, ref: str) -> bytes:
    """Rewrite the sheet's <dimension> so it claims a much larger grid."""
    import re
    import zipfile

    src = zipfile.ZipFile(io.BytesIO(content))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            data = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                data = re.sub(rb'<dimension ref="[^"]*"', b'<dimension ref="' + ref.encode() + b'"', data)
            dst.writestr(item, data)
    return out.getvalue()


# Each of these used to make the API build millions to billions of cells
# before any limit applied (security audit 2026-12-21). They must now be
# refused while the file is read.
@pytest.mark.parametrize(
    ("content", "filename", "message"),
    [
        (b"Name" + b",a" * 200_000 + b"\n" + b"Ada\n" * 1000, "sheet.csv", "more than 100 columns"),
        (b"Name,Company\n" + b"\n" * 1_000_000 + b"Ada,X\n", "sheet.csv", "more than 20,000 lines"),
        (b"Name,Company\n" + b"Ada,X\n" * 5000, "sheet.csv", "limit"),
        (
            _xlsx(lambda s: s.cell(row=1_000_000, column=1, value="x")),
            "sheet.xlsx",
            "more than 20,000 lines",
        ),
        (
            _xlsx(lambda s: s.append(["Name", "Company"] + ["x"] * 150)),
            "sheet.xlsx",
            "more than 100 columns",
        ),
    ],
    ids=["wide-csv", "blank-line-csv", "long-csv", "far-row-xlsx", "wide-xlsx"],
)
def test_preview_refuses_oversized_grids(client, auth_headers, content, filename, message):
    response = _preview(client, auth_headers, content, filename)
    assert response.status_code == 400
    assert message in response.json()["detail"]


def test_preview_ignores_claimed_xlsx_dimension(client, auth_headers):
    content = _xlsx(lambda s: (s.append(["Name", "Company"]), s.append(["Ada Lovelace", "X"])))
    response = _preview(client, auth_headers, _with_dimension(content, "A1:XFD1048576"), "sheet.xlsx")
    assert response.status_code == 200
    assert [r["company"] for r in response.json()["rows"]] == ["X"]


def test_preview_refuses_xlsx_zip_bomb(client, auth_headers, monkeypatch):
    from app.services import spreadsheet_import

    monkeypatch.setattr(spreadsheet_import, "MAX_XLSX_UNCOMPRESSED_BYTES", 1000)
    content = _xlsx(lambda s: s.append(["Name", "Company"]))
    response = _preview(client, auth_headers, content, "sheet.xlsx")
    assert response.status_code == 400
    assert "too large once unpacked" in response.json()["detail"]
