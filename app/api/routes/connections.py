from uuid import UUID

from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUserId, DbSession
from app.schemas.connection import (
    ConnectionCreate,
    ConnectionResponse,
    ConnectionUpdate,
    LinkedInEnrichRequest,
    LinkedInEnrichResponse,
)
from app.schemas.interaction import InteractionCreate, InteractionResponse
from app.services import connection as connection_service
from app.services import interaction as interaction_service
from app.services.linkedin_enrichment import enrich_from_linkedin

router = APIRouter(prefix="/connections", tags=["connections"])


@router.post("/enrich", response_model=LinkedInEnrichResponse)
async def enrich_linkedin(
    payload: LinkedInEnrichRequest,
    _: CurrentUserId,
) -> LinkedInEnrichResponse:
    return await enrich_from_linkedin(str(payload.linkedin_url))


@router.post("", response_model=ConnectionResponse, status_code=status.HTTP_201_CREATED)
def create_connection(
    payload: ConnectionCreate,
    db: DbSession,
    user_id: CurrentUserId,
) -> ConnectionResponse:
    connection = connection_service.create_connection(db, user_id, payload)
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
) -> ConnectionResponse:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    updated = connection_service.update_connection(db, connection, payload)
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
) -> InteractionResponse:
    connection = connection_service.get_connection(db, user_id, connection_id)
    if connection is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connection not found")
    interaction = interaction_service.create_interaction(db, user_id, connection, payload)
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
