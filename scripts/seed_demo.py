"""Load a realistic demo network so the database has something to look at.

    py scripts/seed_demo.py                     # uses DATABASE_URL from .env
    py scripts/seed_demo.py --reset             # wipe the demo user first

Creates one user (demo@linktrace.dev / demopass123) with connections spread
across every status, a status history showing how each one got there, and
follow-ups that are partly overdue and partly in the future.
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

# No __file__ when piped into `python -` (CI does that in the api container,
# where the working directory /app is already on sys.path).
if "__file__" in globals():
    ROOT = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(ROOT))

from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.auth.password import hash_password
from app.db.session import create_engine_for_url, get_database_url
from app.models.connection import Connection
from app.models.interaction import Interaction
from app.models.user import User

DEMO_EMAIL = "demo@linktrace.dev"
DEMO_PASSWORD = "demopass123"

NOW = datetime.now(UTC)


def days(n: int) -> datetime:
    return NOW + timedelta(days=n)


# (first, last, title, company, status, linkedin_slug, source, followup_offset_days)
PEOPLE = [
    ("Priya", "Raman", "Staff Engineer", "Stripe", "connected", "priya-raman", "referral", -12),
    ("Marcus", "Webb", "Engineering Manager", "Datadog", "connected", "marcus-webb", "conference", -3),
    ("Ana", "Silva", "Recruiter", "Cloudflare", "connected", "ana-silva", "inbound", 41),
    ("Tom", "Nguyen", "Principal SRE", "Netflix", "connected", "tom-nguyen", "mutual friend", 118),
    ("Grace", "Okafor", "VP Engineering", "Figma", "pending", "grace-okafor", "cold outreach", None),
    ("Dan", "Feld", "Backend Engineer", "Ramp", "pending", "dan-feld", "alumni network", None),
    ("Yuki", "Sato", "Data Platform Lead", "Snowflake", "not_connected", "yuki-sato", "job posting", None),
    ("Elena", "Petrova", "CTO", "Seed-stage startup", "not_connected", "elena-petrova", "podcast", None),
]

# (person_index, days_ago, type, direction, method, message, status_to)
# status_to is the status this conversation moved the person into, if any.
HISTORY = [
    (
        0,
        200,
        "linkedin",
        "outbound",
        "LinkedIn connection request",
        "Sent a request after her talk on payment idempotency.",
        "pending",
    ),
    (
        0,
        192,
        "call",
        "inbound",
        "Phone call",
        "30 min chat. She walked me through how Stripe structures its platform teams. Offered to review my resume.",
        "connected",
    ),
    (
        1,
        190,
        "email",
        "outbound",
        "Cold email",
        "Reached out about the observability role posted on their careers page.",
        "pending",
    ),
    (
        1,
        183,
        "meeting",
        "outbound",
        "Coffee (in person)",
        "Coffee downtown. He is hiring in Q1 and asked me to ping him in January.",
        "connected",
    ),
    (
        2,
        40,
        "message",
        "inbound",
        "LinkedIn DM",
        "Ana reached out about a backend opening. Sent her my resume.",
        "connected",
    ),
    (
        2,
        34,
        "call",
        "outbound",
        "Screening call",
        "Recruiter screen went well. Waiting on the hiring manager loop.",
        None,
    ),
    (
        3,
        62,
        "meeting",
        "outbound",
        "Video call",
        "Talked about chaos engineering practice. He recommended two books and an internal blog series.",
        "connected",
    ),
    (4, 9, "email", "outbound", "Cold email", "Emailed about her team's hiring plans. No reply yet.", "pending"),
    (
        5,
        21,
        "linkedin",
        "outbound",
        "LinkedIn DM",
        "Messaged after seeing his post about Ramp's ledger rewrite. No reply yet.",
        "pending",
    ),
]

# How long before their first conversation each person was added. People with
# no conversations yet were added this many days ago.
ADDED_LEAD_DAYS = 3
ADDED_DAYS_AGO_IF_NO_HISTORY = 14


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=None)
    parser.add_argument("--reset", action="store_true", help="Delete the demo user and its data first")
    args = parser.parse_args()

    url = args.database_url or get_database_url()
    print(f"Database: {url}")
    engine = create_engine_for_url(url)
    Session = sessionmaker(bind=engine)

    with Session() as db:
        existing = db.scalar(select(User).where(User.email == DEMO_EMAIL))
        if existing and args.reset:
            db.delete(existing)  # cascades to connections + interactions
            db.commit()
            existing = None
            print("Removed previous demo data.")
        if existing:
            print(f"Demo user already present ({DEMO_EMAIL}). Re-run with --reset to rebuild.")
            return

        user = User(
            email=DEMO_EMAIL,
            password_hash=hash_password(DEMO_PASSWORD),
            first_name="Demo",
            last_name="User",
        )
        db.add(user)
        db.flush()

        connections: list[Connection] = []
        for first, last, title, company, status, slug, source, followup in PEOPLE:
            conn = Connection(
                user_id=user.id,
                first_name=first,
                last_name=last,
                job_title=title,
                company=company,
                status=status,
                source=source,
                email=f"{first.lower()}.{last.lower()}@example.com",
                phone_number=None,
                linkedin_url=f"https://www.linkedin.com/in/{slug}",
                next_followup_at=days(followup) if followup is not None else None,
                notes_summary=None,
            )
            db.add(conn)
            connections.append(conn)
        db.flush()

        # Entry for when each person was added, as not_connected.
        for idx, conn in enumerate(connections):
            first_contact = max((h[1] for h in HISTORY if h[0] == idx), default=None)
            added_ago = first_contact + ADDED_LEAD_DAYS if first_contact is not None else ADDED_DAYS_AGO_IF_NO_HISTORY
            db.add(
                Interaction(
                    user_id=user.id,
                    connection_id=conn.id,
                    interaction_type="status_change",
                    interaction_date=NOW - timedelta(days=added_ago),
                    status_from=None,
                    status_to="not_connected",
                )
            )

        # Replay conversations oldest first so status_from is always the
        # status the person actually had at that moment.
        current = {idx: "not_connected" for idx in range(len(connections))}
        for idx, ago, itype, direction, method, message, status_to in sorted(HISTORY, key=lambda h: -h[1]):
            conn = connections[idx]
            when = NOW - timedelta(days=ago)
            moved = status_to is not None and status_to != current[idx]
            db.add(
                Interaction(
                    user_id=user.id,
                    connection_id=conn.id,
                    interaction_type=itype,
                    direction=direction,
                    outreach_method=method,
                    message=message,
                    interaction_date=when,
                    status_from=current[idx] if moved else None,
                    status_to=status_to if moved else None,
                )
            )
            if moved:
                current[idx] = status_to
                # Same as the app: the conversation that connects someone dates the connection.
                if status_to == "connected" and conn.connected_on is None:
                    conn.connected_on = when.date()
            if conn.last_contacted_at is None or when > conn.last_contacted_at:
                conn.last_contacted_at = when

        # The replayed history must end where PEOPLE says each person is.
        for idx, conn in enumerate(connections):
            assert current[idx] == conn.status, (
                f"{conn.first_name}: history ends at {current[idx]}, but PEOPLE says {conn.status}"
            )

        db.commit()

    print(
        f"\nSeeded {len(PEOPLE)} connections, {len(HISTORY)} conversations "
        f"and {len(PEOPLE)} 'added to network' entries."
    )
    print(f"Login: {DEMO_EMAIL} / {DEMO_PASSWORD}")
    overdue = sum(1 for p in PEOPLE if p[7] is not None and p[7] < 0)
    print(f"{overdue} connections are already overdue for follow-up.")


if __name__ == "__main__":
    main()
