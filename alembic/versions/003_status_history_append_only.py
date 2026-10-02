"""status history on interactions, append-only audit trail

* interactions gains status_from / status_to, so the event that moved a
  relationship records the move, and a new 'status_change' type records status
  edits made without a conversation
* a trigger rejects UPDATE on interactions, so history cannot be rewritten.
  DELETE stays allowed: ON DELETE CASCADE from users/connections relies on it.

Existing rows are not backfilled. Their status history was never captured,
and inventing transition dates would put false entries in an audit trail.

Revision ID: 003
Revises: 002
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "003"
down_revision: Union[str, None] = "002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CONNECTION_STATUSES = ("not_connected", "connected", "pending")
OLD_TYPES = ("outreach", "call", "meeting", "message", "linkedin", "email", "other")
NEW_TYPES = OLD_TYPES + ("status_change",)


def _in_list(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.add_column("interactions", sa.Column("status_from", sa.String(length=50), nullable=True))
    op.add_column("interactions", sa.Column("status_to", sa.String(length=50), nullable=True))

    op.drop_constraint("ck_interactions_type", "interactions", type_="check")
    op.create_check_constraint(
        "ck_interactions_type", "interactions", _in_list("interaction_type", NEW_TYPES)
    )
    op.create_check_constraint(
        "ck_interactions_status_from",
        "interactions",
        "status_from IS NULL OR " + _in_list("status_from", CONNECTION_STATUSES),
    )
    op.create_check_constraint(
        "ck_interactions_status_to",
        "interactions",
        "status_to IS NULL OR " + _in_list("status_to", CONNECTION_STATUSES),
    )
    op.create_check_constraint(
        "ck_interactions_status_transition",
        "interactions",
        "(status_from IS NULL OR status_to IS NOT NULL) "
        "AND (status_from IS NULL OR status_from <> status_to)",
    )
    op.create_check_constraint(
        "ck_interactions_status_change_has_target",
        "interactions",
        "interaction_type <> 'status_change' OR status_to IS NOT NULL",
    )

    op.execute(
        """
        CREATE FUNCTION interactions_reject_update() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'interactions is append-only: log a new interaction instead of editing %', OLD.id
                USING ERRCODE = 'restrict_violation';
        END;
        $$;
        """
    )
    op.execute(
        """
        CREATE TRIGGER interactions_append_only
        BEFORE UPDATE ON interactions
        FOR EACH ROW EXECUTE FUNCTION interactions_reject_update();
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS interactions_append_only ON interactions")
    op.execute("DROP FUNCTION IF EXISTS interactions_reject_update()")

    op.drop_constraint("ck_interactions_status_change_has_target", "interactions", type_="check")
    op.drop_constraint("ck_interactions_status_transition", "interactions", type_="check")
    op.drop_constraint("ck_interactions_status_to", "interactions", type_="check")
    op.drop_constraint("ck_interactions_status_from", "interactions", type_="check")
    op.drop_constraint("ck_interactions_type", "interactions", type_="check")

    # Pure status_change rows cannot exist under the old type list. Dropping
    # them loses that history, which is the unavoidable cost of downgrading.
    op.execute("DELETE FROM interactions WHERE interaction_type = 'status_change'")
    op.create_check_constraint(
        "ck_interactions_type", "interactions", _in_list("interaction_type", OLD_TYPES)
    )

    op.drop_column("interactions", "status_to")
    op.drop_column("interactions", "status_from")
