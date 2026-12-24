"""Export a user's people as CSV, with headers the spreadsheet importer recognises."""

import csv
import io
import re
from uuid import UUID

from sqlalchemy.orm import Session

from app.services.connection import list_connections

HEADER = [
    "First name",
    "Last name",
    "Email",
    "Phone",
    "Company",
    "Job title",
    "LinkedIn",
    "Status",
    # Not "Connected on": the importer reads "connected" as the status column.
    "Date connected",
    "Next follow-up",
    "Notes",
]

# A leading + or - is a formula only when what follows isn't a phone number or plain number.
_PLAIN_SIGNED = re.compile(r"^[+-][\d\s().-]*$")


def _safe(value: object) -> str:
    """Stop spreadsheet apps running a cell as a formula (CSV injection)."""
    text = "" if value is None else str(value)
    if text[:1] in ("=", "@", "\t", "\r") or (text[:1] in ("+", "-") and not _PLAIN_SIGNED.match(text)):
        return "'" + text
    return text


def export_csv(db: Session, user_id: UUID) -> str:
    out = io.StringIO()
    out.write("\ufeff")  # BOM: Excel otherwise misreads accented names
    writer = csv.writer(out)
    writer.writerow(HEADER)
    for c in list_connections(db, user_id):
        writer.writerow(
            _safe(v)
            for v in (
                c.first_name,
                c.last_name,
                c.email,
                c.phone_number,
                c.company,
                c.job_title,
                c.linkedin_url,
                c.status,
                c.connected_on.isoformat() if c.connected_on else None,
                c.next_followup_at.date().isoformat() if c.next_followup_at else None,
                c.notes_summary,
            )
        )
    return out.getvalue()
