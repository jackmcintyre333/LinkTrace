from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, EmailStr, Field, HttpUrl, computed_field

from app.models.enums import ConnectionStatus
from app.schemas.followup import check_followup

# Sent as null, it means "no reminder"; left out, the server picks the default.
FollowupAt = Annotated[datetime | None, AfterValidator(check_followup)]


class ConnectionCreate(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: EmailStr | None = None
    phone_number: str | None = None
    linkedin_url: HttpUrl | str | None = None
    job_title: str | None = None
    company: str | None = None
    status: ConnectionStatus = ConnectionStatus.NOT_CONNECTED
    source: str | None = None
    notes_summary: str | None = None
    connected_on: date | None = None
    next_followup_at: FollowupAt = None
    linkedin_not_applicable: bool = False
    company_not_applicable: bool = False


class ConnectionUpdate(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: EmailStr | None = None
    phone_number: str | None = None
    linkedin_url: HttpUrl | str | None = None
    job_title: str | None = None
    company: str | None = None
    status: ConnectionStatus | None = None
    source: str | None = None
    notes_summary: str | None = None
    next_followup_at: FollowupAt = None
    connected_on: date | None = None
    linkedin_not_applicable: bool | None = None
    company_not_applicable: bool | None = None


# Info the app nudges the user to fill in. Phone, email and job title are
# optional and never asked for.
MissingField = Literal["status", "connected_on", "notes_summary", "linkedin_url", "company"]


class ConnectionResponse(BaseModel):
    id: UUID
    first_name: str | None
    last_name: str | None
    email: str | None
    phone_number: str | None
    linkedin_url: str | None
    job_title: str | None
    company: str | None
    status: str
    source: str | None
    last_contacted_at: datetime | None
    next_followup_at: datetime | None
    notes_summary: str | None
    connected_on: date | None
    linkedin_not_applicable: bool
    company_not_applicable: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @computed_field
    @property
    def missing_fields(self) -> list[MissingField]:
        """What still needs filling in, in the order the UI asks for it."""
        missing: list[MissingField] = []
        if self.status == ConnectionStatus.UNKNOWN.value:
            missing.append("status")
        if self.status == ConnectionStatus.CONNECTED.value and self.connected_on is None:
            missing.append("connected_on")
        if not (self.notes_summary or "").strip():
            missing.append("notes_summary")
        if not self.linkedin_url and not self.linkedin_not_applicable:
            missing.append("linkedin_url")
        if not self.company and not self.company_not_applicable:
            missing.append("company")
        return missing


class LinkedInEnrichRequest(BaseModel):
    linkedin_url: HttpUrl


class LinkedInEnrichResponse(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone_number: str | None = None
    linkedin_url: str
    job_title: str | None = None
    company: str | None = None
    source: str = Field(default="linkedin_enrichment")
    enriched: bool = False
    message: str | None = None
