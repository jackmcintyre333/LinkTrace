import enum
from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import ConnectionStatus, InteractionType
from app.schemas.interaction import LoggableType

MAX_IMPORT_ROWS = 1000


class ImportField(str, enum.Enum):
    """What a spreadsheet column is read as."""

    NAME = "name"  # full name, split into first / last
    FIRST_NAME = "first_name"
    LAST_NAME = "last_name"
    EMAIL = "email"
    PHONE_NUMBER = "phone_number"
    LINKEDIN_URL = "linkedin_url"
    COMPANY = "company"
    JOB_TITLE = "job_title"
    STATUS = "status"
    CONNECTED_AT = "connected_at"
    NOTES = "notes"
    # Unrecognised columns: appended to notes as "Header: value" so nothing
    # in the sheet is silently dropped.
    EXTRA = "extra"
    IGNORE = "ignore"


class ImportIssue(BaseModel):
    level: Literal["warning", "error"]
    message: str
    field: str | None = None


class ImportRow(BaseModel):
    """One spreadsheet row, cleaned into connection fields.

    ``connected_at`` is only set when the date came from the sheet or the user
    typed one; rows without it fall back to the import's default date.
    """

    row_number: int
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone_number: str | None = None
    linkedin_url: str | None = None
    company: str | None = None
    job_title: str | None = None
    # Blank in the sheet means we don't know, not "not connected".
    status: ConnectionStatus = ConnectionStatus.UNKNOWN
    source: str | None = None
    notes_summary: str | None = None
    connected_at: date | None = None
    # Overrides the batch interaction type for this row (connected rows only).
    interaction_type: LoggableType | None = None


class ImportPreviewRow(ImportRow):
    issues: list[ImportIssue] = Field(default_factory=list)
    # Why this row would be skipped as a duplicate, if it would be.
    duplicate_of: str | None = None


class ImportGrid(BaseModel):
    """The raw sheet, sent back by the client to re-read it with a new mapping."""

    headers: list[str]
    cells: list[list[str]] = Field(max_length=MAX_IMPORT_ROWS)
    row_numbers: list[int] = Field(max_length=MAX_IMPORT_ROWS)


class ImportRemapRequest(ImportGrid):
    mapping: list[ImportField]


class ImportPreviewResponse(ImportGrid):
    mapping: list[ImportField]
    rows: list[ImportPreviewRow]


class ImportCommitRequest(BaseModel):
    rows: list[ImportRow] = Field(max_length=MAX_IMPORT_ROWS)
    default_date: date
    # How the user connected with the connected rows; each gets one interaction.
    interaction_type: LoggableType = InteractionType.LINKEDIN
    # Follow-up this many months after each connected row's date; null = no reminder.
    followup_months: Literal[1, 3, 6, 12] | None = 6


class ImportRowResult(BaseModel):
    row_number: int
    outcome: Literal["created", "duplicate", "failed"]
    message: str | None = None
    connection_id: UUID | None = None


class ImportCommitResponse(BaseModel):
    created: int
    duplicates: int
    failed: int
    results: list[ImportRowResult]
