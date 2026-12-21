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
from app.models.enums import ConnectionStatus, InteractionDirection, InteractionType

_TYPE_VALUES = ", ".join(f"'{t.value}'" for t in InteractionType)
_DIRECTION_VALUES = ", ".join(f"'{d.value}'" for d in InteractionDirection)
_STATUS_VALUES = ", ".join(f"'{s.value}'" for s in ConnectionStatus)


class Interaction(Base):
    """One entry in the history of a connection.

    Every touch — the outreach, the reply, the coffee chat — is its own row,
    and so is every status change. A single row can carry all four facts about
    an event: what happened (type, method, message), when (interaction_date),
    how it moved the relationship (status_from -> status_to), and the follow-up
    it scheduled (followup_reminder_date). Logged interactions can be edited
    and deleted; status_change rows (system entries) cannot, and deleting an
    interaction that carried a status change leaves a system entry in its place.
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
    # Set when this event changed the connection's status. status_from is NULL
    # for the row written when the connection was first added.
    status_from: Mapped[str | None] = mapped_column(String(50))
    status_to: Mapped[str | None] = mapped_column(String(50))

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
        CheckConstraint(
            f"status_from IS NULL OR status_from IN ({_STATUS_VALUES})",
            name="ck_interactions_status_from",
        ),
        CheckConstraint(
            f"status_to IS NULL OR status_to IN ({_STATUS_VALUES})",
            name="ck_interactions_status_to",
        ),
        # A transition needs a destination, and must actually change something.
        CheckConstraint(
            "(status_from IS NULL OR status_to IS NOT NULL) AND (status_from IS NULL OR status_from <> status_to)",
            name="ck_interactions_status_transition",
        ),
        CheckConstraint(
            f"interaction_type <> '{InteractionType.STATUS_CHANGE.value}' OR status_to IS NOT NULL",
            name="ck_interactions_status_change_has_target",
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
