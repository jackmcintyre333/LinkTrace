"""Run success-path and failure-path API checks against a running server.

Usage:
    # Terminal 1: start the server
    py -m uvicorn app.main:app --reload

    # Terminal 2: run tests
    py scripts/smoke_test.py
    py scripts/smoke_test.py --base-url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime, timedelta

import httpx

PASS = 0
FAIL = 0


def check(name: str, condition: bool, detail: str = "") -> None:
    global PASS, FAIL
    if condition:
        PASS += 1
        print(f"  PASS  {name}")
    else:
        FAIL += 1
        print(f"  FAIL  {name}" + (f" — {detail}" if detail else ""))


def section(title: str) -> None:
    print(f"\n{title}")
    print("-" * len(title))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--email", default="smoke@example.com")
    # Must meet the sign-up password rules (app/schemas/auth.py).
    parser.add_argument("--password", default="Smoke-test-pass1")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    try:
        # Behind Cloudflare Access (the CI preview), a service token gets
        # past the login page. Unset locally, where there is no Access.
        access = {
            "CF-Access-Client-Id": os.environ.get("CF_ACCESS_CLIENT_ID", ""),
            "CF-Access-Client-Secret": os.environ.get("CF_ACCESS_CLIENT_SECRET", ""),
        }
        headers = access if all(access.values()) else {}
        client = httpx.Client(base_url=base, timeout=10.0, headers=headers)
        client.get("/health")
    except httpx.ConnectError:
        print(f"Cannot reach {base}. Start the server first:\n  py -m uvicorn app.main:app --reload")
        sys.exit(1)

    section("Health")
    r = client.get("/health")
    check("GET /health returns 200", r.status_code == 200, r.text)

    section("Auth failures")
    r = client.get("/connections")
    check("GET /connections without token -> 401", r.status_code == 401, str(r.status_code))

    r = client.post("/auth/login", json={"email": "nobody@example.com", "password": "wrong"})
    check("Login with bad credentials -> 401", r.status_code == 401, str(r.status_code))

    r = client.post("/auth/register", json={"email": "bad", "password": "short"})
    check("Register with invalid email/password -> 422", r.status_code == 422, str(r.status_code))

    section("Auth success")
    r = client.post(
        "/auth/register",
        json={"email": args.email, "password": args.password, "first_name": "Smoke", "last_name": "Test"},
    )
    # 409: the account is left over from an earlier run against the same database.
    check("Register", r.status_code in (201, 409), r.text)
    r = client.post("/auth/login", json={"email": args.email, "password": args.password})
    check("Login returns token", r.status_code == 200 and "access_token" in r.json(), r.text)
    token = r.json().get("access_token", "")
    if not token:
        # Every later check needs a session; stop here rather than crash.
        print(f"\nResults: {PASS} passed, {FAIL} failed (stopped: no access token)")
        sys.exit(1)
    headers = {"Authorization": f"Bearer {token}"}

    r = client.get("/auth/me", headers=headers)
    check("GET /auth/me", r.status_code == 200 and r.json()["email"] == args.email, r.text)

    section("Connection success path")
    r = client.post(
        "/connections/enrich",
        headers=headers,
        json={"linkedin_url": "https://www.linkedin.com/in/jane-doe"},
    )
    check("LinkedIn enrich", r.status_code == 200 and r.json()["first_name"] == "Jane", r.text)

    r = client.post(
        "/connections",
        headers=headers,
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
    check("Create connection", r.status_code == 201, r.text)
    connection_id = r.json().get("id", "")
    check("New connection has no follow-up yet", r.json().get("next_followup_at") is None)

    r = client.put(f"/connections/{connection_id}", headers=headers, json={"status": "connected"})
    check(
        "Mark connected schedules follow-up", r.status_code == 200 and r.json()["next_followup_at"] is not None, r.text
    )

    r = client.post(
        f"/connections/{connection_id}/interactions",
        headers=headers,
        json={
            "interaction_type": "meeting",
            "outreach_method": "linkedin",
            "message": "Coffee chat about backend roles.",
            "interaction_date": datetime.now(UTC).isoformat(),
        },
    )
    check("Log interaction", r.status_code == 201, r.text)

    r = client.get(f"/connections/{connection_id}/interactions", headers=headers)
    types = [e["interaction_type"] for e in r.json()] if r.status_code == 200 else []
    check(
        "History records meeting, status change and creation",
        types == ["meeting", "status_change", "status_change"],
        r.text,
    )
    r = client.post(
        f"/connections/{connection_id}/interactions",
        headers=headers,
        json={"interaction_type": "status_change"},
    )
    check("Client cannot forge a status_change entry -> 422", r.status_code == 422, str(r.status_code))

    r = client.get("/connections", headers=headers)
    check("List connections includes Sarah", r.status_code == 200 and any(c["id"] == connection_id for c in r.json()))

    section("Connection failures")
    r = client.get("/connections/00000000-0000-0000-0000-000000000099", headers=headers)
    check("Get missing connection -> 404", r.status_code == 404, str(r.status_code))

    r = client.post(
        f"/connections/{connection_id}/interactions",
        headers=headers,
        json={"interaction_type": "not_a_real_type"},
    )
    check("Invalid interaction type -> 422", r.status_code == 422, str(r.status_code))

    section("Delete (soft) and verify")
    r = client.delete(f"/connections/{connection_id}", headers=headers)
    check("Delete connection -> 204", r.status_code == 204, str(r.status_code))

    r = client.get(f"/connections/{connection_id}", headers=headers)
    check("Deleted connection hidden from GET -> 404", r.status_code == 404, str(r.status_code))

    r = client.get("/connections", headers=headers)
    check("Deleted connection hidden from list", not any(c["id"] == connection_id for c in r.json()))

    section("Reminders")
    r = client.post(
        "/connections",
        headers=headers,
        json={"first_name": "Due", "last_name": "Today", "status": "connected"},
    )
    due_id = r.json()["id"]
    now = datetime.now(UTC).replace(microsecond=0)
    week_ago = (now - timedelta(days=7)).isoformat()
    r = client.put(f"/connections/{due_id}", headers=headers, json={"next_followup_at": week_ago})
    stored = r.json().get("next_followup_at") if r.status_code == 200 else None
    # SQLite returns naive timestamps; Postgres includes the offset.
    stored_at = datetime.fromisoformat(stored.replace("Z", "+00:00")) if stored else None
    if stored_at and stored_at.tzinfo is None:
        stored_at = stored_at.replace(tzinfo=UTC)
    check("Follow-up in the past is stored as due now", stored_at is not None and stored_at >= now, r.text)
    # Ask what will be due by the day after a future follow-up.
    tomorrow = (now + timedelta(days=1)).isoformat()
    r = client.put(f"/connections/{due_id}", headers=headers, json={"next_followup_at": tomorrow})
    check("Reschedule follow-up to tomorrow", r.status_code == 200, r.text)
    r = client.get(
        "/reminders/upcoming",
        headers=headers,
        params={"as_of": (now + timedelta(days=2)).isoformat()},
    )
    check(
        "Upcoming reminders includes due connection",
        r.status_code == 200 and any(x["connection_id"] == due_id for x in r.json()),
        r.text,
    )
    r = client.put(f"/connections/{due_id}", headers=headers, json={"next_followup_at": None})
    check("Remove follow-up", r.status_code == 200 and r.json()["next_followup_at"] is None, r.text)

    print(f"\nResults: {PASS} passed, {FAIL} failed")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
