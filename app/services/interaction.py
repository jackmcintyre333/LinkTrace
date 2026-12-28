from datetime import UTC, datetime, tzinfo
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.connection import Connection
from app.models.enums import ConnectionStatus, InteractionType
from app.models.interaction import Interaction
from app.schemas.followup import due_now_if_past
from app.schemas.interaction import InteractionCreate, InteractionUpdate
from app.services.reminder import day_time, default_followup_date, local_day

SYSTEM_ENTRY_EDIT_DETAIL = "Status changes are recorded automatically and can't be edited."
SYSTEM_ENTRY_DELETE_DETAIL = "Status changes are recorded automatically and can't be deleted."


class RuleViolation(ValueError):
    """A request that breaks a business rule. The message is shown to the user (422)."""


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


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


def get_interaction(db: Session, user_id: UUID, connection_id: UUID, interaction_id: UUID) -> Interaction | None:
    stmt = select(Interaction).where(
        Interaction.id == interaction_id,
        Interaction.user_id == user_id,
        Interaction.connection_id == connection_id,
    )
    return db.scalar(stmt)


def refresh_last_contact(db: Session, connection: Connection) -> None:
    """Last contact is the newest logged interaction; status changes don't count."""
    db.flush()
    connection.last_contacted_at = db.scalar(
        select(func.max(Interaction.interaction_date)).where(
            Interaction.connection_id == connection.id,
            Interaction.interaction_type != InteractionType.STATUS_CHANGE.value,
        )
    )


def move_connected_on_earlier(connection: Connection, when: datetime, user_tz: tzinfo) -> None:
    """``connected_on`` only ever moves earlier, never later."""
    if (
        connection.status == ConnectionStatus.CONNECTED.value
        and connection.connected_on is not None
        and local_day(when, user_tz) < connection.connected_on
    ):
        connection.connected_on = local_day(when, user_tz)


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


def add_connecting_interaction(
    db: Session,
    connection: Connection,
    status_from: str | None,
    interaction_type: InteractionType,
    when: datetime | None,
    outreach_method: str | None = None,
    message: str | None = None,
    user_tz: tzinfo = UTC,
) -> Interaction:
    """Log the interaction someone became connected with (or, if already
    connected, just log it). Call after ``status`` and ``next_followup_at``
    are final. Sets connected_on on the transition and refreshes last contact.
    Does not commit.
    """
    when = _utc(when) if when else datetime.now(UTC)
    becomes_connected = status_from != ConnectionStatus.CONNECTED.value
    if becomes_connected:
        connection.connected_on = local_day(when, user_tz)
    else:
        move_connected_on_earlier(connection, when, user_tz)
    interaction = Interaction(
        user_id=connection.user_id,
        connection_id=connection.id,
        interaction_type=interaction_type.value,
        outreach_method=outreach_method,
        message=message,
        interaction_date=when,
        followup_reminder_date=connection.next_followup_at,
        status_from=status_from if becomes_connected else None,
        status_to=ConnectionStatus.CONNECTED.value if becomes_connected else None,
    )
    db.add(interaction)
    refresh_last_contact(db, connection)
    return interaction


def create_interaction(
    db: Session,
    user_id: UUID,
    connection: Connection,
    payload: InteractionCreate,
    user_tz: tzinfo = UTC,
) -> Interaction:
    interaction_date = _utc(payload.interaction_date or datetime.now(UTC))
    followup = payload.followup_reminder_date
    # An interaction from a day before the latest one leaves the follow-up
    # alone, whatever the payload asks; it may still connect the person.
    last = connection.last_contacted_at
    older = last is not None and local_day(interaction_date, user_tz) < local_day(last, user_tz)

    status_from = status_to = None
    if payload.set_connection_followup:
        if older:
            followup = None
        else:
            if payload.clear_followup:
                followup = None
            else:
                followup = followup or due_now_if_past(default_followup_date(interaction_date))
            connection.next_followup_at = followup
        if connection.status != ConnectionStatus.CONNECTED.value:
            status_from = connection.status
            status_to = ConnectionStatus.CONNECTED.value
            connection.status = status_to
            if connection.connected_on is None:
                connection.connected_on = local_day(interaction_date, user_tz)
    move_connected_on_earlier(connection, interaction_date, user_tz)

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
    refresh_last_contact(db, connection)
    db.commit()
    db.refresh(interaction)
    return interaction


def update_interaction(
    db: Session,
    connection: Connection,
    interaction: Interaction,
    payload: InteractionUpdate,
    user_tz: tzinfo = UTC,
) -> Interaction:
    """Edit a logged interaction. Changing its date never touches the follow-up."""
    if interaction.interaction_type == InteractionType.STATUS_CHANGE.value:
        raise RuleViolation(SYSTEM_ENTRY_EDIT_DETAIL)
    data = payload.model_dump(exclude_unset=True)
    if "interaction_type" in data:
        data["interaction_type"] = data["interaction_type"].value
    for key, value in data.items():
        setattr(interaction, key, value)
    if "interaction_date" in data:
        move_connected_on_earlier(connection, data["interaction_date"], user_tz)
    refresh_last_contact(db, connection)
    db.commit()
    db.refresh(interaction)
    return interaction


def connected_marker_date(connection: Connection, user_tz: tzinfo = UTC) -> datetime | None:
    """When a "-> Connected" system entry is dated: on ``connected_on``, so the
    history and the "Connected on" card agree. None means now."""
    return day_time(connection.connected_on, user_tz=user_tz) if connection.connected_on else None


def _replacement_date(connection: Connection, interaction: Interaction, user_tz: tzinfo) -> datetime:
    """The system entry that replaces a deleted connecting interaction sits at
    min(connected_on, the interaction's date)."""
    when = _utc(interaction.interaction_date)
    if (
        interaction.status_to == ConnectionStatus.CONNECTED.value
        and connection.connected_on is not None
        and connection.connected_on < local_day(when, user_tz)
    ):
        return day_time(connection.connected_on, user_tz=user_tz)
    return when


def delete_interaction(db: Session, connection: Connection, interaction: Interaction, user_tz: tzinfo = UTC) -> None:
    """Delete a logged interaction. A status change it carried stays in the
    history as a system entry, so the status never reverts."""
    if interaction.interaction_type == InteractionType.STATUS_CHANGE.value:
        raise RuleViolation(SYSTEM_ENTRY_DELETE_DETAIL)
    if interaction.status_to is not None:
        db.add(
            Interaction(
                user_id=interaction.user_id,
                connection_id=interaction.connection_id,
                interaction_type=InteractionType.STATUS_CHANGE.value,
                interaction_date=_replacement_date(connection, interaction, user_tz),
                status_from=interaction.status_from,
                status_to=interaction.status_to,
                followup_reminder_date=interaction.followup_reminder_date,
            )
        )
    db.delete(interaction)
    refresh_last_contact(db, connection)
    db.commit()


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
