"""Export a user's people as CSV, with headers the spreadsheet importer recognises."""

import csv
import io
import re
from datetime import UTC, tzinfo
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.interaction import Interaction
from app.services.connection import list_connections
from app.services.reminder import local_day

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
    # Every logged conversation, oldest first, one per line. Read back as notes.
    "Timeline",
]

# A leading + or - is a formula only when what follows isn't a phone number or plain number.
_PLAIN_SIGNED = re.compile(r"^[+-][\d\s().-]*$")


def _safe(value: object) -> str:
    """Stop spreadsheet apps running a cell as a formula (CSV injection)."""
    text = "" if value is None else str(value)
    if text[:1] in ("=", "@", "\t", "\r") or (text[:1] in ("+", "-") and not _PLAIN_SIGNED.match(text)):
        return "'" + text
    return text


def _timeline_line(i: Interaction, user_tz: tzinfo) -> str:
    line = f"{local_day(i.interaction_date, user_tz).isoformat()} {i.interaction_type}"
    if i.outreach_method:
        line += f" via {i.outreach_method}"
    if i.status_from and i.status_to:
        line += f" ({i.status_from} -> {i.status_to})"
    if i.message:
        line += f": {i.message}"
    return line


def _timelines(db: Session, user_id: UUID, user_tz: tzinfo) -> dict[UUID, str]:
    lines: dict[UUID, list[str]] = {}
    rows = db.scalars(select(Interaction).where(Interaction.user_id == user_id).order_by(Interaction.interaction_date))
    for i in rows:
        lines.setdefault(i.connection_id, []).append(_timeline_line(i, user_tz))
    return {cid: "\n".join(items) for cid, items in lines.items()}


def export_csv(db: Session, user_id: UUID, user_tz: tzinfo = UTC) -> str:
    """Dates are calendar days in ``user_tz``, matching what the app shows."""
    out = io.StringIO()
    out.write("\ufeff")  # BOM: Excel otherwise misreads accented names
    writer = csv.writer(out)
    writer.writerow(HEADER)
    timelines = _timelines(db, user_id, user_tz)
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
                local_day(c.next_followup_at, user_tz).isoformat() if c.next_followup_at else None,
                c.notes_summary,
                timelines.get(c.id),
            )
        )
    return out.getvalue()
