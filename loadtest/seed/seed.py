"""Create or remove the load-test accounts.

Runs inside the api image (it imports the app), as a Kubernetes Job:

    python /seed/seed.py seed      # create loadtest+1..N@<domain>, each with contacts
    python /seed/seed.py cleanup   # delete them and everything they own

Accounts are made in the database directly, not through POST /auth/register,
which allows only 10 sign-ups an hour per IP. Re-running `seed` skips accounts
that already exist. `cleanup` deletes the users; connections, interactions
and reminders go with them through ON DELETE CASCADE, including everything
k6 created while logged in as them.

Env: DATABASE_URL, LOADTEST_PASSWORD (seed only), ACCOUNTS (default 50),
CONNECTIONS_PER_ACCOUNT (default 25), ACCOUNT_DOMAIN (default linktrace.org).
"""

import os
import sys
from datetime import date, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db.session import create_engine_for_url
from app.models.user import User
from app.schemas.auth import UserRegister
from app.schemas.connection import ConnectionCreate
from app.services.connection import create_connection
from app.services.user import create_user

DOMAIN = os.environ.get("ACCOUNT_DOMAIN", "linktrace.org")
PATTERN = f"loadtest+%@{DOMAIN}"


def seed(db: Session) -> None:
    password = os.environ["LOADTEST_PASSWORD"]
    accounts = int(os.environ.get("ACCOUNTS", "50"))
    per_account = int(os.environ.get("CONNECTIONS_PER_ACCOUNT", "25"))
    made = 0
    for i in range(1, accounts + 1):
        email = f"loadtest+{i}@{DOMAIN}"
        if db.scalar(select(User.id).where(User.email == email)):
            continue
        user = create_user(db, UserRegister(email=email, password=password, first_name="Load", last_name=f"Test {i}"))
        for j in range(per_account):
            connected = j % 3 != 0
            create_connection(
                db,
                user.id,
                ConnectionCreate(
                    first_name=f"Contact{j}",
                    last_name=f"User{i}",
                    company=f"Company {j % 7}",
                    job_title="Engineer",
                    notes_summary="Seeded for load testing.",
                    status="connected" if connected else "pending",
                    connected_on=date.today() - timedelta(days=j * 11) if connected else None,
                    next_followup_at=None,
                    linkedin_not_applicable=True,
                ),
            )
        made += 1
    print(f"seed: created {made} accounts; {accounts - made} already existed", flush=True)


def cleanup(db: Session) -> None:
    count = db.scalar(select(func.count()).select_from(User).where(User.email.like(PATTERN)))
    db.execute(delete(User).where(User.email.like(PATTERN)))
    db.commit()
    print(f"cleanup: deleted {count} loadtest accounts and their data", flush=True)


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action not in {"seed", "cleanup"}:
        sys.exit("usage: seed.py seed|cleanup")
    with Session(create_engine_for_url()) as session:
        {"seed": seed, "cleanup": cleanup}[action](session)
