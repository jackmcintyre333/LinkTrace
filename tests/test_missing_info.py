from datetime import UTC, date, datetime


def _create(client, auth_headers, **fields):
    response = client.post("/connections", headers=auth_headers, json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def _update(client, auth_headers, connection_id, **fields):
    return client.put(f"/connections/{connection_id}", headers=auth_headers, json=fields)


def _import_one(client, auth_headers, **row):
    response = client.post(
        "/connections/import",
        headers=auth_headers,
        json={"rows": [{"row_number": 2, **row}], "default_date": "2025-09-01"},
    )
    result = response.json()["results"][0]
    assert result["outcome"] == "created", result
    return client.get(f"/connections/{result['connection_id']}", headers=auth_headers).json()


def test_missing_fields_lists_what_to_fill_in(client, auth_headers):
    bare = _create(client, auth_headers, first_name="Ada")
    # Phone, email and job title are optional; status not_connected is known.
    assert bare["missing_fields"] == ["notes_summary", "linkedin_url", "company"]

    complete = _create(
        client,
        auth_headers,
        first_name="Grace",
        company="Navy Labs",
        linkedin_url="https://www.linkedin.com/in/grace",
        notes_summary="Met at a conference",
        status="connected",
        connected_on="2025-05-01",
    )
    assert complete["missing_fields"] == []
    assert complete["connected_on"] == "2025-05-01"


def test_whitespace_notes_count_as_missing(client, auth_headers):
    connection = _create(client, auth_headers, first_name="Ada", notes_summary="   ")
    assert "notes_summary" in connection["missing_fields"]


def test_not_applicable_silences_linkedin_and_company(client, auth_headers):
    connection = _create(client, auth_headers, first_name="Uncle Paul", notes_summary="Family")
    updated = _update(
        client,
        auth_headers,
        connection["id"],
        linkedin_not_applicable=True,
        company_not_applicable=True,
    ).json()
    assert updated["missing_fields"] == []

    undone = _update(client, auth_headers, connection["id"], company_not_applicable=False).json()
    assert undone["missing_fields"] == ["company"]


def test_unset_flags_are_left_alone(client, auth_headers):
    connection = _create(client, auth_headers, first_name="Ada", linkedin_not_applicable=True)
    updated = _update(
        client, auth_headers, connection["id"], notes_summary="x", linkedin_not_applicable=None
    ).json()
    assert updated["linkedin_not_applicable"] is True


def test_becoming_connected_fills_connected_on(client, auth_headers):
    today = datetime.now(UTC).date().isoformat()

    created = _create(client, auth_headers, first_name="Ada", status="connected")
    assert created["connected_on"] == today

    pending = _create(client, auth_headers, first_name="Grace", status="pending")
    assert pending["connected_on"] is None
    assert "connected_on" not in pending["missing_fields"]  # only asked once connected
    updated = _update(client, auth_headers, pending["id"], status="connected").json()
    assert updated["connected_on"] == today

    chosen = _create(client, auth_headers, first_name="Alan", status="pending")
    updated = _update(
        client, auth_headers, chosen["id"], status="connected", connected_on="2024-03-02"
    ).json()
    assert updated["connected_on"] == "2024-03-02"


def test_logging_an_interaction_fills_connected_on_with_its_date(client, auth_headers):
    connection = _create(client, auth_headers, first_name="Ada")
    response = client.post(
        f"/connections/{connection['id']}/interactions",
        headers=auth_headers,
        json={
            "interaction_type": "call",
            "interaction_date": datetime(2025, 4, 3, 15, tzinfo=UTC).isoformat(),
        },
    )
    assert response.status_code == 201
    updated = client.get(f"/connections/{connection['id']}", headers=auth_headers).json()
    assert updated["status"] == "connected"
    assert updated["connected_on"] == "2025-04-03"


def test_unknown_status_cannot_be_chosen(client, auth_headers):
    response = client.post(
        "/connections", headers=auth_headers, json={"first_name": "Ada", "status": "unknown"}
    )
    assert response.status_code == 422

    connection = _create(client, auth_headers, first_name="Grace")
    assert _update(client, auth_headers, connection["id"], status="unknown").status_code == 422


def test_imported_unknown_status_is_missing_until_chosen(client, auth_headers):
    imported = _import_one(client, auth_headers, first_name="Ada")
    assert imported["status"] == "unknown"
    assert imported["missing_fields"][0] == "status"
    assert imported["next_followup_at"] is None

    # The edit form re-sends the current status; that must not be rejected.
    resent = _update(client, auth_headers, imported["id"], status="unknown", notes_summary="Hi")
    assert resent.status_code == 200

    chosen = _update(client, auth_headers, imported["id"], status="connected").json()
    assert "status" not in chosen["missing_fields"]
    assert chosen["connected_on"] == datetime.now(UTC).date().isoformat()
    history = client.get(f"/connections/{imported['id']}/interactions", headers=auth_headers).json()
    assert [(h["status_from"], h["status_to"]) for h in history] == [
        ("unknown", "connected"),
        (None, "unknown"),
    ]


def test_import_only_trusts_real_dates(client, auth_headers):
    dated = _import_one(
        client, auth_headers, first_name="Ada", status="connected", connected_at="2026-06-17"
    )
    assert dated["connected_on"] == "2026-06-17"

    undated = _import_one(client, auth_headers, first_name="Grace", status="connected")
    assert undated["connected_on"] is None
    assert date.fromisoformat(undated["next_followup_at"][:10]) > date(2025, 9, 1)
    assert "connected_on" in undated["missing_fields"]
