import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid as GenericUuid

from app.models.base import Base, uuid_pk
from app.models.enums import NotificationStatus

_STATUS_VALUES = ", ".join(f"'{s.value}'" for s in NotificationStatus)


class ReminderNotification(Base):
    """One reminder email for one scheduled follow-up.

    The reminder worker's ledger. ``(connection_id, followup_at)`` is unique,
    so each scheduled follow-up produces at most one email no matter how often
    or how concurrently the worker runs. Rescheduling a follow-up gives it a
    new ``followup_at`` and therefore a new row.
    """

    __tablename__ = "reminder_notifications"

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
    )
    followup_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default=NotificationStatus.PENDING.value, nullable=False
    )
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_error: Mapped[str | None] = mapped_column(Text)
    provider_message_id: Mapped[str | None] = mapped_column(String(200))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            f"status IN ({_STATUS_VALUES})", name="ck_reminder_notifications_status"
        ),
        UniqueConstraint(
            "connection_id", "followup_at", name="uq_reminder_notifications_followup"
        ),
        # Hot path: the worker's "what still needs sending?" scan.
        Index("ix_reminder_notifications_status", "status"),
    )
