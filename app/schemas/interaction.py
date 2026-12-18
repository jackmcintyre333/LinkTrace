from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, field_validator, model_validator

from app.models.enums import InteractionDirection, InteractionType
from app.schemas.followup import check_followup


class InteractionCreate(BaseModel):
    interaction_type: InteractionType
    direction: InteractionDirection | None = None
    outreach_method: str | None = None
    message: str | None = None
    interaction_date: datetime | None = None
    followup_reminder_date: Annotated[datetime | None, AfterValidator(check_followup)] = None
    set_connection_followup: bool = Field(
        default=True,
        description="When true, updates last_contacted_at and may schedule follow-up on the connection.",
    )
    clear_followup: bool = Field(
        default=False,
        description="When true, logs the contact but leaves the connection with no follow-up.",
    )

    @model_validator(mode="after")
    def check_clear_followup(self) -> Self:
        if self.clear_followup and self.followup_reminder_date is not None:
            raise ValueError("clear_followup cannot be combined with followup_reminder_date")
        if self.clear_followup and not self.set_connection_followup:
            raise ValueError("clear_followup requires set_connection_followup")
        return self

    @field_validator("interaction_type")
    @classmethod
    def reject_system_types(cls, value: InteractionType) -> InteractionType:
        if value == InteractionType.STATUS_CHANGE:
            raise ValueError(
                "status_change entries are recorded automatically; "
                "change the connection's status with PUT /connections/{id} instead"
            )
        return value


class InteractionResponse(BaseModel):
    id: UUID
    connection_id: UUID
    interaction_type: str
    direction: str | None
    outreach_method: str | None
    message: str | None
    interaction_date: datetime
    followup_reminder_date: datetime | None
    status_from: str | None
    status_to: str | None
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
