"""first-run onboarding tour

* users gains onboarding_completed_at; null means the tour has not been
  finished or skipped yet
* existing users are backfilled to now() so only new signups see the tour

Revision ID: 008
Revises: 007
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "008"
down_revision: Union[str, None] = "007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("onboarding_completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    users = sa.table("users", sa.column("onboarding_completed_at", sa.DateTime(timezone=True)))
    op.execute(users.update().values(onboarding_completed_at=sa.func.now()))


def downgrade() -> None:
    op.drop_column("users", "onboarding_completed_at")
