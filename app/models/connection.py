import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy import false as sa_false
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import Uuid as GenericUuid

from app.models.base import Base, TimestampMixin, uuid_pk
from app.models.enums import ConnectionStatus

_STATUS_VALUES = ", ".join(f"'{s.value}'" for s in ConnectionStatus)


class Connection(Base, TimestampMixin):
    """A person in the user's network.

    Rows are soft-deleted (``deleted_at`` set) rather than removed, so the
    audit trail in ``interactions`` always resolves to a real person.
    """

    __tablename__ = "connections"

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        GenericUuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    first_name: Mapped[str | None] = mapped_column(String(100))
    last_name: Mapped[str | None] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(320))
    phone_number: Mapped[str | None] = mapped_column(String(50))
    linkedin_url: Mapped[str | None] = mapped_column(String(500))
    job_title: Mapped[str | None] = mapped_column(String(200))
    company: Mapped[str | None] = mapped_column(String(200))

    status: Mapped[str] = mapped_column(
        String(50),
        default=ConnectionStatus.NOT_CONNECTED.value,
        nullable=False,
    )
    source: Mapped[str | None] = mapped_column(String(200))
    last_contacted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_followup_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes_summary: Mapped[str | None] = mapped_column(Text)
    # When the user connected with this person. Editable, unlike the
    # status_change history, and empty when unknown so it can be asked for.
    connected_on: Mapped[date | None] = mapped_column(Date)
    # "Doesn't have one or Not Applicable": stops asking for a LinkedIn URL or company.
    linkedin_not_applicable: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=sa_false(), nullable=False
    )
    company_not_applicable: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=sa_false(), nullable=False
    )

    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user = relationship("User", back_populates="connections")
    interactions = relationship(
        "Interaction",
        back_populates="connection",
        order_by="Interaction.interaction_date.desc()",
        # Two FK paths exist to interactions (connection_id, and the composite
        # (connection_id, user_id) tenant guard), so name the one to join on.
        foreign_keys="Interaction.connection_id",
        cascade="all, delete",
        passive_deletes=True,
    )

    __table_args__ = (
        # Reject typo'd statuses at the database, not just in Pydantic.
        CheckConstraint(
            f"status IN ({_STATUS_VALUES})",
            name="ck_connections_status",
        ),
        # A person must have at least one human-readable identifier.
        CheckConstraint(
            "first_name IS NOT NULL OR last_name IS NOT NULL "
            "OR email IS NOT NULL OR linkedin_url IS NOT NULL",
            name="ck_connections_identifiable",
        ),
        # Target for the composite FK on interactions, which is what stops an
        # interaction from pointing at another user's connection.
        UniqueConstraint("id", "user_id", name="uq_connections_id_user"),
        # One row per LinkedIn profile per user, ignoring soft-deleted rows.
        # Only lower() here: Postgres rewrites trim(x) as TRIM(BOTH FROM x),
        # which Alembic then reports as permanent drift on every autogenerate.
        # Whitespace is stripped in the service layer instead.
        Index(
            "uq_connections_user_linkedin",
            "user_id",
            func.lower(linkedin_url),
            unique=True,
            postgresql_where=(deleted_at.is_(None)) & (linkedin_url.is_not(None)),
            sqlite_where=(deleted_at.is_(None)) & (linkedin_url.is_not(None)),
        ),
        # Hot path: "which of my connections are due for follow-up?"
        Index(
            "ix_connections_followup_due",
            "user_id",
            "next_followup_at",
            postgresql_where=(deleted_at.is_(None)) & (next_followup_at.is_not(None)),
            sqlite_where=(deleted_at.is_(None)) & (next_followup_at.is_not(None)),
        ),
        # Hot path: list a user's live connections.
        Index("ix_connections_user_active", "user_id", "deleted_at"),
    )
