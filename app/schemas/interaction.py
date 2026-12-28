from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.models.enums import InteractionDirection, InteractionType
from app.schemas.followup import check_followup, check_interaction_date

InteractionDate = Annotated[datetime | None, AfterValidator(check_interaction_date)]

SYSTEM_TYPE_MESSAGE = (
    "status_change entries are recorded automatically; "
    "change the connection's status with PUT /connections/{id} instead"
)


def _reject_system_type(value: InteractionType | None) -> InteractionType | None:
    if value == InteractionType.STATUS_CHANGE:
        raise ValueError(SYSTEM_TYPE_MESSAGE)
    return value


LoggableType = Annotated[InteractionType, AfterValidator(_reject_system_type)]


class FirstInteraction(BaseModel):
    """The interaction logged as someone becomes connected (connection create/update)."""

    interaction_type: LoggableType
    outreach_method: str | None = None
    message: str | None = None
    interaction_date: InteractionDate = None


class InteractionUpdate(BaseModel):
    """Edit a logged interaction. Fields left out are unchanged."""

    interaction_type: LoggableType | None = None
    outreach_method: str | None = None
    message: str | None = None
    interaction_date: InteractionDate = None

    @model_validator(mode="after")
    def check_required_not_null(self) -> Self:
        for name in ("interaction_type", "interaction_date"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} can't be null")
        return self


class InteractionCreate(BaseModel):
    interaction_type: LoggableType
    direction: InteractionDirection | None = None
    outreach_method: str | None = None
    message: str | None = None
    interaction_date: InteractionDate = None
    followup_reminder_date: Annotated[datetime | None, AfterValidator(check_followup)] = None
    set_connection_followup: bool = Field(
        default=True,
        description="When true, may connect the person and schedule a follow-up on the connection.",
    )
    clear_followup: bool = Field(
        default=False,
        description="When true, logs the contact but leaves the connection with no follow-up.",
    )
    utc_offset_minutes: int = Field(
        default=0,
        ge=-14 * 60,
        le=14 * 60,
        description="The user's offset from UTC (New York in winter is -300), used to tell which "
        "calendar day the interaction and the latest one fall on for them.",
    )

    @model_validator(mode="after")
    def check_clear_followup(self) -> Self:
        if self.clear_followup and self.followup_reminder_date is not None:
            raise ValueError("clear_followup cannot be combined with followup_reminder_date")
        if self.clear_followup and not self.set_connection_followup:
            raise ValueError("clear_followup requires set_connection_followup")
        return self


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
