"""backfill connected_on from the interaction that connected someone

Connected people with no connected_on, whose history has a logged interaction
(not a system entry) that moved them to connected, get that interaction's date.
Logging an interaction already sets connected_on; rows written outside that
path (the demo seed, older versions) could miss it, and the person page then
asked for a date the timeline already shows.

System entries are skipped on purpose: an import without a real date dates its
"added as connected" entry on a guessed default date, and that guess should
stay a gap for the user to fill in.

Revision ID: 007
Revises: 006
"""

from typing import Sequence, Union

from alembic import op

revision: str = "007"
down_revision: Union[str, None] = "006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE connections AS c
        SET connected_on = sub.first_connected
        FROM (
            SELECT connection_id, CAST(MIN(interaction_date) AS DATE) AS first_connected
            FROM interactions
            WHERE status_to = 'connected' AND interaction_type <> 'status_change'
            GROUP BY connection_id
        ) AS sub
        WHERE c.id = sub.connection_id
          AND c.status = 'connected'
          AND c.connected_on IS NULL
        """
    )


def downgrade() -> None:
    # Data backfill: the filled dates are indistinguishable from real ones.
    pass
