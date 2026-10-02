"""integrity constraints, tenant isolation, and query indexes

Adds the guarantees the initial schema left to application code:

* status / interaction_type / direction are checked in the database
* an interaction can no longer reference another user's connection
* one live row per LinkedIn profile per user
* indexes for the two hot reads (follow-ups due, connection timeline)

Revision ID: 002
Revises: 001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "002"
down_revision: Union[str, None] = "001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CONNECTION_STATUSES = ("not_connected", "connected", "pending")
INTERACTION_TYPES = (
    "outreach",
    "call",
    "meeting",
    "message",
    "linkedin",
    "email",
    "other",
)
INTERACTION_DIRECTIONS = ("outbound", "inbound")


def _in_list(column: str, values: Sequence[str]) -> str:
    rendered = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({rendered})"


def upgrade() -> None:
    # --- connections ---------------------------------------------------
    op.create_unique_constraint(
        "uq_connections_id_user", "connections", ["id", "user_id"]
    )
    op.create_check_constraint(
        "ck_connections_status",
        "connections",
        _in_list("status", CONNECTION_STATUSES),
    )
    op.create_check_constraint(
        "ck_connections_identifiable",
        "connections",
        "first_name IS NOT NULL OR last_name IS NOT NULL "
        "OR email IS NOT NULL OR linkedin_url IS NOT NULL",
    )
    op.create_index(
        "uq_connections_user_linkedin",
        "connections",
        ["user_id", sa.text("lower(linkedin_url)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL AND linkedin_url IS NOT NULL"),
    )
    op.create_index(
        "ix_connections_followup_due",
        "connections",
        ["user_id", "next_followup_at"],
        postgresql_where=sa.text(
            "deleted_at IS NULL AND next_followup_at IS NOT NULL"
        ),
    )
    op.create_index(
        "ix_connections_user_active", "connections", ["user_id", "deleted_at"]
    )

    # --- interactions ---------------------------------------------------
    op.create_check_constraint(
        "ck_interactions_type",
        "interactions",
        _in_list("interaction_type", INTERACTION_TYPES),
    )
    op.create_check_constraint(
        "ck_interactions_direction",
        "interactions",
        "direction IS NULL OR " + _in_list("direction", INTERACTION_DIRECTIONS),
    )
    op.create_foreign_key(
        "fk_interactions_connection_user",
        "interactions",
        "connections",
        ["connection_id", "user_id"],
        ["id", "user_id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_interactions_timeline",
        "interactions",
        ["connection_id", "interaction_date"],
    )


def downgrade() -> None:
    op.drop_index("ix_interactions_timeline", table_name="interactions")
    op.drop_constraint(
        "fk_interactions_connection_user", "interactions", type_="foreignkey"
    )
    op.drop_constraint("ck_interactions_direction", "interactions", type_="check")
    op.drop_constraint("ck_interactions_type", "interactions", type_="check")

    op.drop_index("ix_connections_user_active", table_name="connections")
    op.drop_index("ix_connections_followup_due", table_name="connections")
    op.drop_index("uq_connections_user_linkedin", table_name="connections")
    op.drop_constraint("ck_connections_identifiable", "connections", type_="check")
    op.drop_constraint("ck_connections_status", "connections", type_="check")
    op.drop_constraint("uq_connections_id_user", "connections", type_="unique")
