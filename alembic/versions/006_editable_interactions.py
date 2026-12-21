"""editable interactions; follow-ups only for connected people

* drops the interactions_append_only trigger and its function (Postgres only):
  logged interactions can now be edited and deleted through the API. Status
  changes stay protected in the app: system entries can't be edited or
  deleted, and deleting an interaction that carried a status change writes a
  system entry in its place.
* clears next_followup_at for every connection that isn't connected. This is a
  one-time, irreversible data change: downgrade does not restore those dates.

Revision ID: 006
Revises: 005
"""

from typing import Sequence, Union

from alembic import op

revision: str = "006"
down_revision: Union[str, None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _is_postgres() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def upgrade() -> None:
    if _is_postgres():
        op.execute("DROP TRIGGER IF EXISTS interactions_append_only ON interactions")
        op.execute("DROP FUNCTION IF EXISTS interactions_reject_update()")
    op.execute("UPDATE connections SET next_followup_at = NULL WHERE status <> 'connected'")


def downgrade() -> None:
    # The cleared follow-ups are not restored (see docstring).
    if not _is_postgres():
        return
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
