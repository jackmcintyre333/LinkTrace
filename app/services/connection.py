from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connection import Connection
from app.models.enums import ConnectionStatus
from app.schemas.connection import ConnectionCreate, ConnectionUpdate
from app.services.interaction import record_status_change
from app.services.reminder import default_followup_date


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
    last_contacted_at: datetime | None = None,
    fill_connected_on: bool = True,
) -> Connection:
    """Create a connection and its first history row.

    ``added_at`` backdates that history row and the follow-up it schedules
    (used by spreadsheet import); it defaults to now. A connected person with
    no ``connected_on`` gets today's date, unless ``fill_connected_on`` is off
    (import only trusts real dates from the sheet).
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
        last_contacted_at=last_contacted_at,
        connected_on=payload.connected_on,
        linkedin_not_applicable=payload.linkedin_not_applicable,
        company_not_applicable=payload.company_not_applicable,
    )
    if "next_followup_at" in payload.model_fields_set:
        connection.next_followup_at = payload.next_followup_at  # None = no reminder
    elif payload.status == ConnectionStatus.CONNECTED:
        connection.next_followup_at = default_followup_date(added_at)
    if payload.status == ConnectionStatus.CONNECTED and fill_connected_on and connection.connected_on is None:
        connection.connected_on = (added_at or datetime.now(UTC)).date()
    db.add(connection)
    db.flush()  # assigns connection.id for the history row
    # First history entry: when this person entered the network, and as what.
    record_status_change(db, connection, None, connection.status, when=added_at)
    db.commit()
    db.refresh(connection)
    return connection


def update_connection(
    db: Session,
    connection: Connection,
    payload: ConnectionUpdate,
) -> Connection:
    data = payload.model_dump(exclude_unset=True)
    previous_status = connection.status

    if "email" in data and data["email"] is not None:
        data["email"] = str(data["email"])
    if "linkedin_url" in data:
        data["linkedin_url"] = _normalize_url(data["linkedin_url"])
    if "status" in data and data["status"] is not None:
        data["status"] = data["status"].value
    for flag in ("linkedin_not_applicable", "company_not_applicable"):
        if data.get(flag, False) is None:
            del data[flag]

    for key, value in data.items():
        setattr(connection, key, value)

    new_status = connection.status
    if (
        new_status == ConnectionStatus.CONNECTED.value
        and previous_status != ConnectionStatus.CONNECTED.value
        and connection.next_followup_at is None
        and "next_followup_at" not in data  # an explicit null means no reminder
    ):
        connection.next_followup_at = default_followup_date()
    if (
        new_status == ConnectionStatus.CONNECTED.value
        and previous_status != ConnectionStatus.CONNECTED.value
        and connection.connected_on is None
    ):
        connection.connected_on = datetime.now(UTC).date()

    if new_status != previous_status:
        record_status_change(db, connection, previous_status, new_status)

    db.commit()
    db.refresh(connection)
    return connection


def soft_delete_connection(db: Session, connection: Connection) -> None:
    connection.deleted_at = datetime.now(UTC)
    db.commit()


def mark_contacted(
    db: Session,
    connection: Connection,
    contacted_at: datetime | None = None,
    schedule_followup: bool = True,
) -> Connection:
    when = contacted_at or datetime.now(UTC)
    if when.tzinfo is None:
        when = when.replace(tzinfo=UTC)
    connection.last_contacted_at = when
    if schedule_followup:
        connection.next_followup_at = default_followup_date(when)
    db.commit()
    db.refresh(connection)
    return connection
