from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.exc import IntegrityError

from app import analytics
from app.api.deps import CurrentUserId, DbSession, RedisDep, UserTz, require_write_access
from app.api.rate_limit import limit_enrich
from app.models.enums import ConnectionStatus
from app.schemas.connection import (
    ConnectionCreate,
    ConnectionResponse,
    ConnectionUpdate,
    LinkedInEnrichRequest,
    LinkedInEnrichResponse,
)
from app.schemas.interaction import InteractionCreate, InteractionResponse, InteractionUpdate
from app.services import connection as connection_service
from app.services.connection_export import export_csv
from app.services import interaction as interaction_service
from app.services.linkedin_enrichment import enrich_from_linkedin

# Writes need a live subscription when billing is on; reads never do.
router = APIRouter(prefix="/connections", tags=["connections"], dependencies=[Depends(require_write_access)])


@router.get("/export.csv")
def export_connections(db: DbSession, user_id: CurrentUserId, user_tz: UserTz) -> Response:
    """Download everything you added. Works even after a subscription ends."""
    return Response(
        content=export_csv(db, user_id, user_tz),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="linktrace-people.csv"'},
    )


@router.post("/enrich", response_model=LinkedInEnrichResponse, dependencies=[Depends(limit_enrich)])
async def enrich_linkedin(
    payload: LinkedInEnrichRequest,
    _: CurrentUserId,
    redis: RedisDep,
) -> LinkedInEnrichResponse:
    return await enrich_from_linkedin(str(payload.linkedin_url), redis)


DUPLICATE_LINKEDIN_DETAIL = (
    "A connection with this LinkedIn URL already exists. Update that connection instead of creating a duplicate."
)


def _conflict(exc: IntegrityError) -> HTTPException:
    """Translate a database constraint violation into a client-facing error.

    Without this the unique index on (user_id, linkedin_url) surfaces as a
    500, which blames the server for what is really a bad request.
    """
    text = str(getattr(exc, "orig", exc))
    if "uq_connections_user_linkedin" in text:
        detail = DUPLICATE_LINKEDIN_DETAIL
    elif "ck_connections_identifiable" in text:
        detail = "A connection needs at least a name, email, or LinkedIn URL."
    elif "ck_connections_status" in text:
        detail = "Unknown status value."
    else:
        detail = "Request conflicts with existing data."
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


UNKNOWN_STATUS_DETAIL = "'unknown' is only set by spreadsheet import. Choose connected, pending, or not connected."


@router.post("", response_model=ConnectionResponse, status_code=status.HTTP_201_CREATED)
def create_connection(
    payload: ConnectionCreate,
    db: DbSession,
    user_id: CurrentUserId,
    user_tz: UserTz,
) -> ConnectionResponse:
    if payload.status == ConnectionStatus.UNKNOWN:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=UNKNOWN_STATUS_DETAIL)
    try:
        connection = connection_service.create_connection(db, user_id, payload, user_tz=user_tz)
    except IntegrityError as exc:
        db.rollback()
        raise _conflict(exc) from exc
    analytics.emit("connection_added", user_id=user_id, status=connection.status)
    return ConnectionResponse.model_validate(connection)


@router.get("", response_model=list[ConnectionResponse])
def list_connections(db: DbSession, user_id: CurrentUserId) -> list[ConnectionResponse]:
    connections = connection_service.list_connections(db, user_id)
    return [ConnectionResponse.model_validate(c) for c in connections]


@router.get("/{connection_id}", response_model=ConnectionResponse)
def get_connection(
    connection_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
) -> ConnectionResponse:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    return ConnectionResponse.model_validate(connection)


@router.put("/{connection_id}", response_model=ConnectionResponse)
def update_connection(
    connection_id: UUID,
    payload: ConnectionUpdate,
    db: DbSession,
    user_id: CurrentUserId,
    user_tz: UserTz,
) -> ConnectionResponse:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    # Re-sending "unknown" for a connection that already is unknown is fine;
    # moving a known status back to unknown isn't.
    if payload.status == ConnectionStatus.UNKNOWN and connection.status != ConnectionStatus.UNKNOWN.value:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=UNKNOWN_STATUS_DETAIL)
    try:
        updated = connection_service.update_connection(db, connection, payload, user_tz)
    except interaction_service.RuleViolation as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    except IntegrityError as exc:
        db.rollback()
        raise _conflict(exc) from exc
    return ConnectionResponse.model_validate(updated)


@router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_connection(
    connection_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
) -> None:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    connection_service.soft_delete_connection(db, connection)


@router.post(
    "/{connection_id}/interactions",
    response_model=InteractionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_interaction(
    connection_id: UUID,
    payload: InteractionCreate,
    db: DbSession,
    user_id: CurrentUserId,
    user_tz: UserTz,
) -> InteractionResponse:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    interaction = interaction_service.create_interaction(db, user_id, connection, payload, user_tz)
    analytics.emit("interaction_logged", user_id=user_id, interaction_type=payload.interaction_type)
    return InteractionResponse.model_validate(interaction)


@router.get("/{connection_id}/interactions", response_model=list[InteractionResponse])
def list_interactions(
    connection_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
) -> list[InteractionResponse]:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    interactions = interaction_service.list_interactions(db, user_id, connection_id)
    return [InteractionResponse.model_validate(i) for i in interactions]


def _get_interaction_or_404(db: DbSession, user_id: UUID, connection_id: UUID, interaction_id: UUID):
    connection = connection_service.get_connection(db, user_id, connection_id)
    interaction = (
        interaction_service.get_interaction(db, user_id, connection_id, interaction_id) if connection else None
    )
    if interaction is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interaction not found")
    return connection, interaction


@router.patch("/{connection_id}/interactions/{interaction_id}", response_model=InteractionResponse)
def update_interaction(
    connection_id: UUID,
    interaction_id: UUID,
    payload: InteractionUpdate,
    db: DbSession,
    user_id: CurrentUserId,
    user_tz: UserTz,
) -> InteractionResponse:
    connection, interaction = _get_interaction_or_404(db, user_id, connection_id, interaction_id)
    try:
        updated = interaction_service.update_interaction(db, connection, interaction, payload, user_tz)
    except interaction_service.RuleViolation as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return InteractionResponse.model_validate(updated)


@router.delete("/{connection_id}/interactions/{interaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_interaction(
    connection_id: UUID,
    interaction_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
    user_tz: UserTz,
) -> None:
    connection, interaction = _get_interaction_or_404(db, user_id, connection_id, interaction_id)
    try:
        interaction_service.delete_interaction(db, connection, interaction, user_tz)
    except interaction_service.RuleViolation as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
