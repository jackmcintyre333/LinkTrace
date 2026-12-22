"""server-side session revocation

* users gains token_version. Every access token carries the version it was
  issued under; bumping the stored value (POST /auth/logout) makes every
  older token invalid. Tokens issued before this column existed carry no
  version and count as 0, so existing sessions keep working.

Revision ID: 009
Revises: 008
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "009"
down_revision: Union[str, None] = "008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("users", "token_version")
