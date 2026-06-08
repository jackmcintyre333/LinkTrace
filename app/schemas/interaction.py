from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import InteractionDirection, InteractionType


class InteractionCreate(BaseModel):
    interaction_type: InteractionType
    direction: InteractionDirection | None = None
    outreach_method: str | None = None
    message: str | None = None
    interaction_date: datetime | None = None
    followup_reminder_date: datetime | None = None
    set_connection_followup: bool = Field(
        default=True,
        description="When true, updates last_contacted_at and may schedule follow-up on the connection.",
    )


class InteractionResponse(BaseModel):
    id: UUID
    connection_id: UUID
    interaction_type: str
    direction: str | None
    outreach_method: str | None
    message: str | None
    interaction_date: datetime
    followup_reminder_date: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ReminderItem(BaseModel):
    connection_id: UUID
    first_name: str | None
    last_name: str | None
    linkedin_url: str | None
    next_followup_at: datetime
    notes_summary: str | None

    model_config = {"from_attributes": True}
