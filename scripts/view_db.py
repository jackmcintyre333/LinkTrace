"""Print database contents for local inspection.

Usage:
    py scripts/view_db.py
    py scripts/view_db.py --database-url sqlite:///./linktrace.db
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.db.session import create_engine_for_url, get_database_url, init_db
from app.models.connection import Connection
from app.models.interaction import Interaction
from app.models.user import User


def main() -> None:
    parser = argparse.ArgumentParser(description="View LinkTrace database tables")
    parser.add_argument(
        "--database-url",
        default=None,
        help="Database URL (defaults to DATABASE_URL from .env)",
    )
    args = parser.parse_args()
    database_url = args.database_url or get_database_url()
    if not database_url:
        print("Set DATABASE_URL in .env or pass --database-url", file=sys.stderr)
        sys.exit(1)

    print(f"Database: {database_url}\n")
    engine = create_engine_for_url(database_url)
    init_db(engine)
    Session = sessionmaker(bind=engine)

    with Session() as db:
        users = db.scalars(select(User).order_by(User.created_at)).all()
        connections = db.scalars(select(Connection).order_by(Connection.created_at)).all()
        interactions = db.scalars(select(Interaction).order_by(Interaction.interaction_date)).all()

    print(f"\n=== USERS ({len(users)}) ===")
    for user in users:
        print(f"  {user.id}  {user.email}  ({user.first_name or ''} {user.last_name or ''})")

    print(f"\n=== CONNECTIONS ({len(connections)}) ===")
    for conn in connections:
        deleted = " [DELETED]" if conn.deleted_at else ""
        print(
            f"  {conn.id}{deleted}\n"
            f"    name: {conn.first_name or ''} {conn.last_name or ''}\n"
            f"    status: {conn.status}  company: {conn.company or '-'}\n"
            f"    email: {conn.email or '-'}  linkedin: {conn.linkedin_url or '-'}\n"
            f"    last_contacted: {conn.last_contacted_at}  next_followup: {conn.next_followup_at}\n"
            f"    notes: {(conn.notes_summary or '-')[:80]}"
        )

    print(f"\n=== INTERACTIONS ({len(interactions)}) ===")
    for item in interactions:
        print(
            f"  {item.id}  connection={item.connection_id}\n"
            f"    type: {item.interaction_type}  method: {item.outreach_method or '-'}\n"
            f"    date: {item.interaction_date}\n"
            f"    message: {(item.message or '-')[:80]}"
        )
    print()


if __name__ == "__main__":
    main()
