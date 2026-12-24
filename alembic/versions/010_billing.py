"""subscriptions

* users gains a mirror of the Stripe subscription: customer and subscription
  ids, status, trial end, current period end, cancel_at_period_end and
  is_founding_member.
* stripe_events records webhook event ids already handled, so a retried
  delivery is processed once.

Revision ID: 010
Revises: 009
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "010"
down_revision: Union[str, None] = "009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("stripe_customer_id", sa.String(255), nullable=True))
    op.create_unique_constraint("uq_users_stripe_customer_id", "users", ["stripe_customer_id"])
    op.add_column("users", sa.Column("stripe_subscription_id", sa.String(255), nullable=True))
    op.add_column("users", sa.Column("subscription_status", sa.String(32), nullable=True))
    op.add_column("users", sa.Column("trial_ends_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("current_period_end", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "users",
        sa.Column("cancel_at_period_end", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "users",
        sa.Column("is_founding_member", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "stripe_events",
        sa.Column("id", sa.String(255), primary_key=True),
        sa.Column("type", sa.String(100), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("stripe_events")
    op.drop_constraint("uq_users_stripe_customer_id", "users", type_="unique")
    for column in (
        "is_founding_member",
        "cancel_at_period_end",
        "current_period_end",
        "trial_ends_at",
        "subscription_status",
        "stripe_subscription_id",
        "stripe_customer_id",
    ):
        op.drop_column("users", column)
