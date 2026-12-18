from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connection import Connection
from app.models.enums import ConnectionStatus, InteractionType
from app.models.interaction import Interaction
from app.schemas.interaction import InteractionCreate
from app.services.reminder import default_followup_date


def list_interactions(db: Session, user_id: UUID, connection_id: UUID) -> list[Interaction]:
    stmt = (
        select(Interaction)
        .where(
            Interaction.user_id == user_id,
            Interaction.connection_id == connection_id,
        )
        .order_by(Interaction.interaction_date.desc())
    )
    return list(db.scalars(stmt).all())


def record_status_change(
    db: Session,
    connection: Connection,
    status_from: str | None,
    status_to: str,
    when: datetime | None = None,
) -> Interaction:
    """Append a status_change row for a status edit made outside a conversation.

    Call after the connection's status and next_followup_at are final, so the
    row captures the follow-up that the change scheduled. Does not commit.
    """
    entry = Interaction(
        user_id=connection.user_id,
        connection_id=connection.id,
        interaction_type=InteractionType.STATUS_CHANGE.value,
        interaction_date=when or datetime.now(UTC),
        status_from=status_from,
        status_to=status_to,
        followup_reminder_date=connection.next_followup_at,
    )
    db.add(entry)
    return entry


def create_interaction(
    db: Session,
    user_id: UUID,
    connection: Connection,
    payload: InteractionCreate,
) -> Interaction:
    interaction_date = payload.interaction_date or datetime.now(UTC)
    if interaction_date.tzinfo is None:
        interaction_date = interaction_date.replace(tzinfo=UTC)

    followup = payload.followup_reminder_date
    if followup and followup.tzinfo is None:
        followup = followup.replace(tzinfo=UTC)

    status_from = status_to = None
    if payload.set_connection_followup:
        if payload.clear_followup:
            followup = None
        else:
            followup = followup or default_followup_date(interaction_date)
        connection.last_contacted_at = interaction_date
        connection.next_followup_at = followup
        if connection.status != ConnectionStatus.CONNECTED.value:
            status_from = connection.status
            status_to = ConnectionStatus.CONNECTED.value
            connection.status = status_to
            if connection.connected_on is None:
                connection.connected_on = interaction_date.date()

    # One row holds the whole event: what happened, when, the status move it
    # caused, and the follow-up it scheduled.
    interaction = Interaction(
        user_id=user_id,
        connection_id=connection.id,
        interaction_type=payload.interaction_type.value,
        direction=payload.direction.value if payload.direction else None,
        outreach_method=payload.outreach_method,
        message=payload.message,
        interaction_date=interaction_date,
        followup_reminder_date=followup,
        status_from=status_from,
        status_to=status_to,
    )
    db.add(interaction)
    db.commit()
    db.refresh(interaction)
    return interaction


def get_upcoming_reminders(db: Session, user_id: UUID, before: datetime | None = None) -> list[Connection]:
    now = before or datetime.now(UTC)
    if now.tzinfo is None:
        now = now.replace(tzinfo=UTC)
    stmt = (
        select(Connection)
        .where(
            Connection.user_id == user_id,
            Connection.deleted_at.is_(None),
            Connection.next_followup_at.is_not(None),
            Connection.next_followup_at <= now,
        )
        .order_by(Connection.next_followup_at.asc())
    )
    return list(db.scalars(stmt).all())
