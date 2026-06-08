from datetime import UTC, datetime

from fastapi import APIRouter, Query

from app.api.deps import CurrentUserId, DbSession
from app.schemas.interaction import ReminderItem
from app.services import interaction as interaction_service

router = APIRouter(prefix="/reminders", tags=["reminders"])


@router.get("/upcoming", response_model=list[ReminderItem])
def upcoming_reminders(
    db: DbSession,
    user_id: CurrentUserId,
    as_of: datetime | None = Query(
        default=None,
        description="Return connections with next_followup_at on or before this time (defaults to now).",
    ),
) -> list[ReminderItem]:
    when = as_of or datetime.now(UTC)
    connections = interaction_service.get_upcoming_reminders(db, user_id, when)
    return [
        ReminderItem(
            connection_id=c.id,
            first_name=c.first_name,
            last_name=c.last_name,
            linkedin_url=c.linkedin_url,
            next_followup_at=c.next_followup_at,
            notes_summary=c.notes_summary,
        )
        for c in connections
        if c.next_followup_at is not None
    ]
