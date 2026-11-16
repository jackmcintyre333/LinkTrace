"""email reminder notifications

* users gains email_notifications_enabled / email_notifications_confirmed_at
  for double opt-in
* reminder_notifications is the worker's ledger: one row per scheduled
  follow-up, unique on (connection_id, followup_at), so a reminder is emailed
  at most once however often the worker runs

Revision ID: 004
Revises: 003
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "004"
down_revision: Union[str, None] = "003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NOTIFICATION_STATUSES = ("pending", "sent", "failed", "skipped")


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "email_notifications_enabled",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.add_column(
        "users",
        sa.Column("email_notifications_confirmed_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "reminder_notifications",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "connection_id",
            sa.Uuid(),
            sa.ForeignKey("connections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("followup_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("provider_message_id", sa.String(length=200), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN (" + ", ".join(f"'{s}'" for s in NOTIFICATION_STATUSES) + ")",
            name="ck_reminder_notifications_status",
        ),
        sa.UniqueConstraint(
            "connection_id", "followup_at", name="uq_reminder_notifications_followup"
        ),
    )
    op.create_index(
        "ix_reminder_notifications_user_id", "reminder_notifications", ["user_id"]
    )
    op.create_index(
        "ix_reminder_notifications_status", "reminder_notifications", ["status"]
    )


def downgrade() -> None:
    op.drop_index("ix_reminder_notifications_status", table_name="reminder_notifications")
    op.drop_index("ix_reminder_notifications_user_id", table_name="reminder_notifications")
    op.drop_table("reminder_notifications")
    op.drop_column("users", "email_notifications_confirmed_at")
    op.drop_column("users", "email_notifications_enabled")
