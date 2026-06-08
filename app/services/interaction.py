from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connection import Connection
from app.models.enums import ConnectionStatus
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

    interaction = Interaction(
        user_id=user_id,
        connection_id=connection.id,
        interaction_type=payload.interaction_type.value,
        direction=payload.direction.value if payload.direction else None,
        outreach_method=payload.outreach_method,
        message=payload.message,
        interaction_date=interaction_date,
        followup_reminder_date=followup,
    )
    db.add(interaction)

    if payload.set_connection_followup:
        connection.last_contacted_at = interaction_date
        connection.next_followup_at = followup or default_followup_date(interaction_date)
        if connection.status != ConnectionStatus.CONNECTED.value:
            connection.status = ConnectionStatus.CONNECTED.value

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
