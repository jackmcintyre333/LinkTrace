from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, HttpUrl

from app.models.enums import ConnectionStatus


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
    next_followup_at: datetime | None = None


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
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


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
