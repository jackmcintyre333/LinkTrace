"""Load a realistic demo network so the database has something to look at.

    py scripts/seed_demo.py                     # uses DATABASE_URL from .env
    py scripts/seed_demo.py --reset             # wipe the demo user first

Creates one user (demo@linktrace.dev / demopass123) with connections spread
across every status, and an interaction history that puts some follow-ups
in the past (overdue) and some in the future.
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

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

# (person_index, days_ago, type, direction, method, message)
HISTORY = [
    (0, 200, "linkedin", "outbound", "LinkedIn connection request", "Sent a request after her talk on payment idempotency."),
    (0, 192, "call", "inbound", "Phone call", "30 min chat. She walked me through how Stripe structures its platform teams. Offered to review my resume."),
    (1, 190, "email", "outbound", "Cold email", "Reached out about the observability role posted on their careers page."),
    (1, 183, "meeting", "outbound", "Coffee (in person)", "Coffee downtown. He is hiring in Q1 and asked me to ping him in January."),
    (2, 40, "message", "inbound", "LinkedIn DM", "Ana reached out about a backend opening. Sent her my resume."),
    (2, 34, "call", "outbound", "Screening call", "Recruiter screen went well. Waiting on the hiring manager loop."),
    (3, 62, "meeting", "outbound", "Video call", "Talked about chaos engineering practice. He recommended two books and an internal blog series."),
    (4, 9, "email", "outbound", "Cold email", "Emailed about her team's hiring plans. No reply yet."),
    (5, 21, "linkedin", "outbound", "LinkedIn DM", "Messaged after seeing his post about Ramp's ledger rewrite. No reply yet."),
]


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

        for idx, ago, itype, direction, method, message in HISTORY:
            conn = connections[idx]
            when = NOW - timedelta(days=ago)
            db.add(
                Interaction(
                    user_id=user.id,
                    connection_id=conn.id,
                    interaction_type=itype,
                    direction=direction,
                    outreach_method=method,
                    message=message,
                    interaction_date=when,
                )
            )
            if conn.last_contacted_at is None or when > conn.last_contacted_at:
                conn.last_contacted_at = when

        db.commit()

    print(f"\nSeeded {len(PEOPLE)} connections and {len(HISTORY)} interactions.")
    print(f"Login: {DEMO_EMAIL} / {DEMO_PASSWORD}")
    overdue = sum(1 for p in PEOPLE if p[7] is not None and p[7] < 0)
    print(f"{overdue} connections are already overdue for follow-up.")


if __name__ == "__main__":
    main()
