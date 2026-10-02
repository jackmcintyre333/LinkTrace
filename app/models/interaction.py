import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import Uuid as GenericUuid

from app.models.base import Base, uuid_pk
from app.models.enums import InteractionDirection, InteractionType

_TYPE_VALUES = ", ".join(f"'{t.value}'" for t in InteractionType)
_DIRECTION_VALUES = ", ".join(f"'{d.value}'" for d in InteractionDirection)


class Interaction(Base):
    """One append-only entry in the audit trail for a connection.

    Every touch — the outreach, the reply, the coffee chat — is its own row.
    Rows are never updated in place, which is what makes the history auditable.
    """

    __tablename__ = "interactions"

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        GenericUuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id: Mapped[uuid.UUID] = mapped_column(
        GenericUuid(as_uuid=True),
        ForeignKey("connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    interaction_type: Mapped[str] = mapped_column(String(50), nullable=False)
    direction: Mapped[str | None] = mapped_column(String(50))
    outreach_method: Mapped[str | None] = mapped_column(String(200))
    message: Mapped[str | None] = mapped_column(Text)
    interaction_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    followup_reminder_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    user = relationship("User", back_populates="interactions")
    connection = relationship(
        "Connection",
        back_populates="interactions",
        foreign_keys=[connection_id],
    )

    __table_args__ = (
        CheckConstraint(
            f"interaction_type IN ({_TYPE_VALUES})",
            name="ck_interactions_type",
        ),
        CheckConstraint(
            f"direction IS NULL OR direction IN ({_DIRECTION_VALUES})",
            name="ck_interactions_direction",
        ),
        # Makes it structurally impossible to log an interaction against
        # someone else's connection: the (connection_id, user_id) pair must
        # exist as a real (id, user_id) pair on connections.
        ForeignKeyConstraint(
            ["connection_id", "user_id"],
            ["connections.id", "connections.user_id"],
            name="fk_interactions_connection_user",
            ondelete="CASCADE",
        ),
        # Hot path: render one connection's timeline newest-first.
        Index("ix_interactions_timeline", "connection_id", "interaction_date"),
    )
