from datetime import UTC, datetime, tzinfo
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connection import Connection
from app.models.enums import ConnectionStatus
from app.schemas.connection import (
    FIRST_INTERACTION_NEEDS_CONNECTED,
    FOLLOWUP_NEEDS_CONNECTED,
    ConnectionCreate,
    ConnectionUpdate,
)
from app.schemas.followup import due_now_if_past
from app.services.interaction import (
    RuleViolation,
    add_connecting_interaction,
    connected_marker_date,
    record_status_change,
)
from app.services.reminder import day_time, default_followup_date, local_day


def _normalize_url(url: str | None) -> str | None:
    """Trim a pasted URL, treating whitespace-only input as absent.

    The unique index on (user_id, lower(linkedin_url)) compares the stored
    value verbatim, so trailing whitespace from a copy-paste would otherwise
    slip a duplicate past it.
    """
    if url is None:
        return None
    cleaned = str(url).strip()
    return cleaned or None


def get_connection(db: Session, user_id: UUID, connection_id: UUID) -> Connection | None:
    stmt = select(Connection).where(
        Connection.id == connection_id,
        Connection.user_id == user_id,
        Connection.deleted_at.is_(None),
    )
    return db.scalar(stmt)


def list_connections(db: Session, user_id: UUID) -> list[Connection]:
    stmt = (
        select(Connection)
        .where(Connection.user_id == user_id, Connection.deleted_at.is_(None))
        .order_by(Connection.updated_at.desc())
    )
    return list(db.scalars(stmt).all())


def create_connection(
    db: Session,
    user_id: UUID,
    payload: ConnectionCreate,
    added_at: datetime | None = None,
    user_tz: tzinfo = UTC,
) -> Connection:
    """Create a connection and its first history row.

    ``added_at`` backdates that history row and the follow-up it schedules
    (used by spreadsheet import); it defaults to now. A connected person with
    no ``connected_on`` gets today's date.

    With ``first_interaction`` (connected only), that interaction is the first
    history row, carrying the move to connected (``status_from`` NULL), and
    no separate "added" status_change row is written.
    """
    connection = Connection(
        user_id=user_id,
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=str(payload.email) if payload.email else None,
        phone_number=payload.phone_number,
        linkedin_url=_normalize_url(payload.linkedin_url),
        job_title=payload.job_title,
        company=payload.company,
        status=payload.status.value,
        source=payload.source,
        notes_summary=payload.notes_summary,
        connected_on=payload.connected_on,
        linkedin_not_applicable=payload.linkedin_not_applicable,
        company_not_applicable=payload.company_not_applicable,
    )
    first = payload.first_interaction
    if first is not None:
        added_at = first.interaction_date or datetime.now(UTC)
    elif added_at is None and payload.status == ConnectionStatus.CONNECTED and payload.connected_on:
        # Connected with no interaction: history and follow-up count from the
        # connected date the user gave.
        added_at = day_time(payload.connected_on, user_tz=user_tz)
    if "next_followup_at" in payload.model_fields_set:
        connection.next_followup_at = payload.next_followup_at  # None = no reminder
    elif payload.status == ConnectionStatus.CONNECTED:
        connection.next_followup_at = due_now_if_past(default_followup_date(added_at))
    if payload.status == ConnectionStatus.CONNECTED and connection.connected_on is None:
        connection.connected_on = local_day(added_at or datetime.now(UTC), user_tz)
    db.add(connection)
    db.flush()  # assigns connection.id for the history row
    if first is not None:
        add_connecting_interaction(
            db,
            connection,
            None,
            first.interaction_type,
            added_at,
            outreach_method=first.outreach_method,
            message=first.message,
            user_tz=user_tz,
        )
    else:
        # First history entry: when this person entered the network, and as what.
        record_status_change(db, connection, None, connection.status, when=added_at)
    db.commit()
    db.refresh(connection)
    return connection


def update_connection(
    db: Session,
    connection: Connection,
    payload: ConnectionUpdate,
    user_tz: tzinfo = UTC,
) -> Connection:
    """Apply an edit. Raises RuleViolation (before changing anything) for a
    follow-up or first_interaction on someone who won't be connected."""
    data = payload.model_dump(exclude_unset=True, exclude={"first_interaction"})
    first = payload.first_interaction
    previous_status = connection.status

    if "email" in data and data["email"] is not None:
        data["email"] = str(data["email"])
    if "linkedin_url" in data:
        data["linkedin_url"] = _normalize_url(data["linkedin_url"])
    if "status" in data:
        if data["status"] is None:
            del data["status"]
        else:
            data["status"] = data["status"].value
    for flag in ("linkedin_not_applicable", "company_not_applicable"):
        if data.get(flag, False) is None:
            del data[flag]

    new_status = data.get("status", previous_status)
    connected = ConnectionStatus.CONNECTED.value
    if new_status != connected:
        if data.get("next_followup_at") is not None:
            raise RuleViolation(FOLLOWUP_NEEDS_CONNECTED)
        if first is not None:
            raise RuleViolation(FIRST_INTERACTION_NEEDS_CONNECTED)
        # Invariant: only connected people have a follow-up.
        data["next_followup_at"] = None

    for key, value in data.items():
        setattr(connection, key, value)

    becomes_connected = new_status == connected and previous_status != connected
    if becomes_connected and connection.next_followup_at is None and "next_followup_at" not in data:
        # An explicit null means no reminder.
        # Count from the interaction, else the connected date, else now.
        anchor = (
            (first.interaction_date if first else None)
            or connected_marker_date(connection, user_tz)
            or datetime.now(UTC)
        )
        connection.next_followup_at = due_now_if_past(default_followup_date(anchor))
    if becomes_connected and connection.connected_on is None:
        connection.connected_on = local_day(datetime.now(UTC), user_tz)

    if first is not None:
        # The interaction carries the status move; no separate status_change row.
        add_connecting_interaction(
            db,
            connection,
            previous_status,
            first.interaction_type,
            first.interaction_date,
            outreach_method=first.outreach_method,
            message=first.message,
            user_tz=user_tz,
        )
    elif new_status != previous_status:
        when = connected_marker_date(connection, user_tz) if new_status == connected else None
        record_status_change(db, connection, previous_status, new_status, when=when)

    db.commit()
    db.refresh(connection)
    return connection


def soft_delete_connection(db: Session, connection: Connection) -> None:
    connection.deleted_at = datetime.now(UTC)
    db.commit()
