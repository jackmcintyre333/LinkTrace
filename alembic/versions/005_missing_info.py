"""track missing connection info

* connections gains connected_on (editable "when did we connect?") and
  linkedin_not_applicable / company_not_applicable ("doesn't have one")
* new 'unknown' status, set by spreadsheet import when a row's status is blank
* connected_on is backfilled from history, except for imported rows whose
  history date was the import's guessed default
* source='spreadsheet_import' is cleared: source is shown as "How you met"

Revision ID: 005
Revises: 004
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "005"
down_revision: Union[str, None] = "004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_STATUSES = ("not_connected", "connected", "pending")
NEW_STATUSES = OLD_STATUSES + ("unknown",)

# (table, constraint, column, nullable)
STATUS_CHECKS = (
    ("connections", "ck_connections_status", "status", False),
    ("interactions", "ck_interactions_status_from", "status_from", True),
    ("interactions", "ck_interactions_status_to", "status_to", True),
)


def _in_list(column: str, values: Sequence[str]) -> str:
    rendered = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({rendered})"


def _replace_status_checks(statuses: Sequence[str]) -> None:
    for table, name, column, nullable in STATUS_CHECKS:
        op.drop_constraint(name, table, type_="check")
        condition = _in_list(column, statuses)
        if nullable:
            condition = f"{column} IS NULL OR {condition}"
        op.create_check_constraint(name, table, condition)


def upgrade() -> None:
    op.add_column("connections", sa.Column("connected_on", sa.Date(), nullable=True))
    op.add_column(
        "connections",
        sa.Column("linkedin_not_applicable", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column(
        "connections",
        sa.Column("company_not_applicable", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    _replace_status_checks(NEW_STATUSES)

    # Created in the app: the first time history shows them becoming connected.
    op.execute(
        """
        UPDATE connections c
        SET connected_on = first_connected.at::date
        FROM (
            SELECT connection_id, min(interaction_date) AS at
            FROM interactions
            WHERE status_to = 'connected'
            GROUP BY connection_id
        ) first_connected
        WHERE first_connected.connection_id = c.id
          AND c.source IS DISTINCT FROM 'spreadsheet_import'
          AND c.source IS DISTINCT FROM 'family'
        """
    )
    # Imported: only rows that had a real date in the sheet, which the import
    # also wrote to last_contacted_at. Rows without one were dated with a
    # guessed default, so they stay empty and get flagged as missing.
    op.execute(
        """
        UPDATE connections
        SET connected_on = last_contacted_at::date
        WHERE source IN ('spreadsheet_import', 'family')
          AND status = 'connected'
          AND last_contacted_at IS NOT NULL
        """
    )
    op.execute("UPDATE connections SET source = NULL WHERE source = 'spreadsheet_import'")
    op.execute("UPDATE connections SET source = 'Family' WHERE source = 'family'")


def downgrade() -> None:
    # 'unknown' becomes 'not_connected', as the import stored it before.
    op.execute("UPDATE connections SET status = 'not_connected' WHERE status = 'unknown'")
    # History is append-only; rewriting it is what a downgrade has to do.
    op.execute("ALTER TABLE interactions DISABLE TRIGGER interactions_append_only")
    # Moves between unknown and not_connected would become a move from a
    # status to itself.
    op.execute(
        "DELETE FROM interactions WHERE "
        "(status_from = 'unknown' AND status_to = 'not_connected') "
        "OR (status_from = 'not_connected' AND status_to = 'unknown')"
    )
    op.execute("UPDATE interactions SET status_from = 'not_connected' WHERE status_from = 'unknown'")
    op.execute("UPDATE interactions SET status_to = 'not_connected' WHERE status_to = 'unknown'")
    op.execute("ALTER TABLE interactions ENABLE TRIGGER interactions_append_only")
    _replace_status_checks(OLD_STATUSES)
    op.drop_column("connections", "company_not_applicable")
    op.drop_column("connections", "linkedin_not_applicable")
    op.drop_column("connections", "connected_on")
