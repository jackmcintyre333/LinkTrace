"""Import connections from a .csv or .xlsx sheet, guessing what each column is.

The flow is stateless: ``preview_file`` reads the upload and returns the raw
grid, a guessed column mapping, and cleaned rows; ``remap`` re-reads the same
grid with a mapping the user changed; ``commit_import`` re-checks whatever rows
the client sends back and creates them one by one.
"""

import csv
import io
import re
import zipfile
from collections.abc import Callable, Iterable
from datetime import UTC, date, datetime, tzinfo
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from openpyxl import load_workbook
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.enums import ConnectionStatus, InteractionType
from app.schemas.connection import ConnectionCreate
from app.schemas.interaction import FirstInteraction
from app.schemas.spreadsheet_import import (
    MAX_IMPORT_ROWS,
    ImportCommitResponse,
    ImportField,
    ImportIssue,
    ImportPreviewResponse,
    ImportPreviewRow,
    ImportRow,
    ImportRowResult,
)
from app.services.connection import create_connection, list_connections
from app.services.linkedin_enrichment import normalize_linkedin_url, validate_linkedin_url
from app.services.reminder import add_months, day_time

MAX_IMPORT_BYTES = 5 * 1024 * 1024
HEADER_SCAN_ROWS = 10
# Limits applied while the file is read, before anything is padded or copied.
# Without them a small upload can describe a huge grid: a header with a
# million delimiters, or an .xlsx whose <dimension>/row numbers claim billions
# of cells, which openpyxl would fill in with empty values.
MAX_IMPORT_COLUMNS = 100
# Non-empty rows kept: the header (possibly below a title block) plus the
# data limit, plus one so split_header can still report "too many rows".
MAX_READ_ROWS = MAX_IMPORT_ROWS + HEADER_SCAN_ROWS + 1
# All lines read, blank ones included. Bounds the work a file of blank lines
# (or an .xlsx with a far-off row number) can cause.
MAX_SCANNED_ROWS = 20_000
# Total uncompressed size of the .xlsx zip members, checked before parsing.
MAX_XLSX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
# Saved as "How you met"; other rows leave it for the user to fill in.
FAMILY_SOURCE = "Family"
# "Via" on the interaction each imported connected row gets.
IMPORTED_OUTREACH_METHOD = "Imported"

# Column widths in the connections table; longer values would fail on insert.
_MAX_LENGTHS = {
    "first_name": 100,
    "last_name": 100,
    "email": 320,
    "phone_number": 50,
    "linkedin_url": 500,
    "company": 200,
    "job_title": 200,
}


class ImportFileError(ValueError):
    """The upload can't be used as a sheet. The message is shown to the user."""


# --- Reading the file --------------------------------------------------------


def read_sheet(filename: str, content: bytes) -> list[list[str]]:
    if len(content) > MAX_IMPORT_BYTES:
        raise ImportFileError("File is larger than 5 MB.")
    name = filename.lower()
    if name.endswith(".xlsx"):
        return _read_xlsx(content)
    if name.endswith(".csv"):
        return _read_csv(content)
    raise ImportFileError("Upload a .csv or .xlsx file.")


def _read_csv(content: bytes) -> list[list[str]]:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        # Excel on Windows saves CSVs as cp1252 unless told otherwise.
        text = content.decode("cp1252", errors="replace")
    first_line = text.split("\n", 1)[0]
    delimiter = max((",", ";", "\t"), key=first_line.count)
    rows = ([cell.strip() for cell in row] for row in csv.reader(io.StringIO(text), delimiter=delimiter))
    return _bounded_rows(rows)


def _read_xlsx(content: bytes) -> list[list[str]]:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            uncompressed = sum(info.file_size for info in archive.infolist())
    except zipfile.BadZipFile as exc:
        raise ImportFileError("Couldn't read this .xlsx file.") from exc
    if uncompressed > MAX_XLSX_UNCOMPRESSED_BYTES:
        raise ImportFileError("This .xlsx file is too large once unpacked.")
    try:
        workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:  # openpyxl raises a grab bag of zip/xml/key errors
        raise ImportFileError("Couldn't read this .xlsx file.") from exc
    try:
        sheet = workbook.worksheets[0]
        # Ignore the size the file claims (<dimension>) and give explicit
        # bounds, so openpyxl never pads rows or fills gaps past them.
        sheet.reset_dimensions()
        rows = (
            [_xlsx_cell_text(v) for v in row]
            for row in sheet.iter_rows(max_row=MAX_SCANNED_ROWS + 1, max_col=MAX_IMPORT_COLUMNS + 1, values_only=True)
        )
        return _bounded_rows(rows)
    finally:
        workbook.close()


def _bounded_rows(rows: Iterable[list[str]]) -> list[list[str]]:
    """Collect rows while enforcing the read limits; trailing empty cells are dropped."""
    out: list[list[str]] = []
    kept = 0
    for scanned, cells in enumerate(rows, start=1):
        if scanned > MAX_SCANNED_ROWS:
            raise ImportFileError(f"The sheet has more than {MAX_SCANNED_ROWS:,} lines.")
        while cells and not cells[-1]:
            cells.pop()
        if len(cells) > MAX_IMPORT_COLUMNS:
            raise ImportFileError(f"The sheet has more than {MAX_IMPORT_COLUMNS} columns.")
        if cells:
            kept += 1
            if kept > MAX_READ_ROWS:
                raise ImportFileError(
                    f"The sheet has more than {MAX_IMPORT_ROWS:,} rows; that is the limit per import."
                )
        # Blank rows stay (as one shared empty list) so sheet row numbers line up.
        out.append(cells if cells else _EMPTY_ROW)
    return out


_EMPTY_ROW: list[str] = []


def _xlsx_cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        # Phone numbers typed into Excel come back as floats.
        return str(int(value))
    return str(value).strip()


def split_header(raw: list[list[str]]) -> tuple[list[str], list[list[str]], list[int]]:
    """Find the header row and return (headers, data rows, sheet row numbers).

    The header is the first row with at least two recognisable column names,
    which skips a title row above the table. Failing that, row 1 is used.
    """
    rows = [(number, cells) for number, cells in enumerate(raw, start=1) if any(cells)]
    if not rows:
        raise ImportFileError("The sheet is empty.")

    header_at = next(
        (
            i
            for i, (_, cells) in enumerate(rows[:HEADER_SCAN_ROWS])
            if sum(field_for_header(c) is not None for c in cells if c) >= 2
        ),
        0,
    )
    headers = list(rows[header_at][1])
    data = [list(cells) for _, cells in rows[header_at + 1 :]]
    row_numbers = [number for number, _ in rows[header_at + 1 :]]
    if not data:
        raise ImportFileError("No rows found below the header row.")
    if len(data) > MAX_IMPORT_ROWS:
        raise ImportFileError(f"The sheet has {len(data)} rows; the limit is {MAX_IMPORT_ROWS:,} per import.")

    width = max(len(headers), *(len(r) for r in data))
    headers += [""] * (width - len(headers))
    data = [r + [""] * (width - len(r)) for r in data]
    # Drop columns with no header and no data (trailing columns in Excel exports).
    keep = [i for i in range(width) if headers[i] or any(r[i] for r in data)]
    headers = [headers[i] or f"Column {i + 1}" for i in keep]
    data = [[r[i] for i in keep] for r in data]
    return headers, data, row_numbers


# --- Guessing the mapping ----------------------------------------------------


def _any(*words: str) -> Callable[[set[str]], bool]:
    return lambda w: not w.isdisjoint(words)


def _name_part(*words: str) -> Callable[[set[str]], bool]:
    return lambda w: "name" in w and not w.isdisjoint(words)


# Checked in order; a header takes the first rule that matches its words.
# Order matters: "Date Connected" is a date and "LinkedIn Connected" a status,
# not a LinkedIn URL; "Contact email" is an email, not a name.
_HEADER_RULES: list[tuple[ImportField, Callable[[set[str]], bool]]] = [
    (ImportField.CONNECTED_AT, _any("date", "when", "since", "added")),
    (ImportField.STATUS, _any("status", "stage", "connected", "relationship")),
    (ImportField.LINKEDIN_URL, _any("linkedin", "profile")),
    (ImportField.EMAIL, _any("email", "mail")),
    (ImportField.PHONE_NUMBER, _any("phone", "mobile", "cell", "tel", "telephone")),
    (ImportField.FIRST_NAME, lambda w: _name_part("first", "given")(w) or _any("firstname", "forename")(w)),
    (ImportField.LAST_NAME, lambda w: _name_part("last", "family")(w) or _any("lastname", "surname")(w)),
    (ImportField.COMPANY, _any("company", "organization", "organisation", "employer", "org", "firm", "business")),
    (ImportField.JOB_TITLE, _any("title", "role", "position", "job", "occupation")),
    (ImportField.NOTES, _any("notes", "note", "comments", "comment", "description", "remarks", "details")),
    (ImportField.NAME, _any("name", "contact", "person", "fullname", "who")),
]


def field_for_header(header: str) -> ImportField | None:
    words = set(re.sub(r"[^a-z0-9]+", " ", header.lower()).split())
    return next((field for field, matches in _HEADER_RULES if matches(words)), None)


def _sniff_column(values: list[str]) -> ImportField | None:
    """Guess an unrecognised column from what most of its values look like."""
    values = [v for v in values if v]
    if not values:
        return None
    for field, looks_like in (
        (ImportField.LINKEDIN_URL, _looks_like_linkedin),
        (ImportField.EMAIL, _looks_like_email),
        (ImportField.PHONE_NUMBER, _looks_like_phone),
    ):
        if sum(map(looks_like, values)) >= 0.6 * len(values):
            return field
    return None


def guess_mapping(headers: list[str], cells: list[list[str]]) -> list[ImportField]:
    mapping: list[ImportField] = []
    taken: set[ImportField] = set()
    for i, header in enumerate(headers):
        field = field_for_header(header) or _sniff_column([row[i] for row in cells])
        # Only notes can come from several columns; a second "email" column
        # goes to notes rather than overwriting the first.
        if field is None or (field in taken and field != ImportField.NOTES):
            field = ImportField.EXTRA
        taken.add(field)
        mapping.append(field)
    return mapping


# --- Reading values ----------------------------------------------------------

_RELATIONSHIP = re.compile(
    r"\b(uncle|aunt|auntie|dad|mom|mum|mother|father|brother|sister|cousin|"
    r"grandma|grandpa|grandmother|grandfather|family)\b|'s\b|\s-\s",
    re.IGNORECASE,
)
_NAME_SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}
_PHONE = re.compile(r"^\+?[\d\s().\-]+$")
_STATUS_WORDS = {
    ConnectionStatus.CONNECTED: {"connected", "yes", "y", "true"},
    ConnectionStatus.PENDING: {
        "pending",
        "reached out to",
        "reached out",
        "requested",
        "invited",
        "contacted",
        "messaged",
    },
    ConnectionStatus.NOT_CONNECTED: {"not connected", "no", "n", "false", "none"},
}
_DATE_FORMATS = (
    "%Y-%m-%d",
    "%m/%d/%Y",
    "%m/%d/%y",
    "%m-%d-%Y",
    "%B %d %Y",
    "%b %d %Y",
    "%d %B %Y",
    "%d %b %Y",
)


def _looks_like_email(value: str) -> bool:
    try:
        validate_email(value, check_deliverability=False)
    except EmailNotValidError:
        return False
    return True


def _looks_like_phone(value: str) -> bool:
    return bool(_PHONE.match(value)) and sum(c.isdigit() for c in value) >= 7


def _looks_like_linkedin(value: str) -> bool:
    return "linkedin.com/" in value.lower()


def split_name(value: str) -> tuple[str | None, str | None, bool]:
    """Split a full name into (first, last, looks_like_a_relationship).

    "Nick Giannotti, SHRM-CP" drops the credential; "Giannotti, Nick" is read
    as last-name-first. Names like "Uncle Paul" or "Tusa's Dad" aren't split.
    """
    value = " ".join(value.split())
    if "," in value:
        before, after = (part.strip() for part in value.split(",", 1))
        after_words = after.replace(".", "").split()
        is_credential = all(
            sum(c.isupper() for c in word) >= 2 or word.lower() in _NAME_SUFFIXES for word in after_words
        )
        value = before if is_credential else f"{after} {before}".strip()
    if _RELATIONSHIP.search(value):
        return value or None, None, True
    first, _, last = value.partition(" ")
    return first or None, last or None, False


def parse_status(value: str) -> tuple[ConnectionStatus, str | None, bool]:
    """Return (status, source override, recognised)."""
    key = " ".join(value.replace("_", " ").lower().split())
    if key == "family":
        return ConnectionStatus.CONNECTED, FAMILY_SOURCE, True
    for status, words in _STATUS_WORDS.items():
        if key in words:
            return status, None, True
    return ConnectionStatus.UNKNOWN, None, False


def parse_date(value: str) -> date | None:
    text = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", value.strip(), flags=re.IGNORECASE)
    text = re.sub(r"\bsept\b", "sep", text, flags=re.IGNORECASE)
    text = " ".join(text.replace(",", " ").split())
    text = re.split(r"[T ]", text, maxsplit=1)[0] if re.match(r"^\d{4}-", text) else text
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def clean_linkedin_url(value: str) -> tuple[str, ImportIssue | None]:
    """Strip tracking query strings and force https://www.linkedin.com."""
    if not _looks_like_linkedin(value):
        return value, ImportIssue(level="warning", field="linkedin_url", message="Doesn't look like a LinkedIn URL.")
    if not re.match(r"^https?://", value, re.IGNORECASE):
        value = "https://" + value
    url = normalize_linkedin_url(value)
    if not validate_linkedin_url(url):
        return url, ImportIssue(
            level="warning",
            field="linkedin_url",
            message="Not a LinkedIn profile URL (expected linkedin.com/in/...).",
        )
    if url.rsplit("/", 1)[-1].startswith("ACoA"):
        return url, ImportIssue(
            level="warning",
            field="linkedin_url",
            message="LinkedIn internal profile ID; open it and copy the readable profile URL if you can.",
        )
    return url, None


# --- Building rows -----------------------------------------------------------


def build_row(
    headers: list[str],
    mapping: list[ImportField],
    cells: list[str],
    row_number: int,
) -> tuple[ImportRow, list[ImportIssue]]:
    values: dict = {}
    issues: list[ImportIssue] = []
    notes: list[str] = []
    extras: list[str] = []
    # The first notes column goes in as-is; any others are labelled.
    primary_notes = mapping.index(ImportField.NOTES) if ImportField.NOTES in mapping else None

    for i, (header, field, value) in enumerate(zip(headers, mapping, cells, strict=False)):
        value = value.strip()
        if not value or field == ImportField.IGNORE:
            continue
        labelled = f"{header}: {value}"

        if field == ImportField.NAME:
            first, last, is_relationship = split_name(value)
            values.setdefault("first_name", first)
            values.setdefault("last_name", last)
            if is_relationship:
                issues.append(
                    ImportIssue(
                        level="warning",
                        field="first_name",
                        message=f"'{value}' doesn't look like a real name; edit it if you know it.",
                    )
                )
        elif field in (ImportField.EMAIL, ImportField.PHONE_NUMBER):
            # Put the value where it belongs regardless of which column it was in.
            target = field.value
            if field == ImportField.EMAIL and _looks_like_phone(value):
                target = "phone_number"
            elif field == ImportField.PHONE_NUMBER and _looks_like_email(value):
                target = "email"
            if target in values:
                extras.append(labelled)
                continue
            values[target] = value
            if target != field.value:
                issues.append(
                    ImportIssue(
                        level="warning",
                        field=target,
                        message=f"Found in the '{header}' column; saved as {target.replace('_', ' ')}.",
                    )
                )
        elif field == ImportField.STATUS:
            status, source, recognised = parse_status(value)
            values["status"] = status
            if source:
                values["source"] = source
            if not recognised:
                issues.append(
                    ImportIssue(
                        level="warning",
                        field="status",
                        message=f"Unrecognised status '{value}'; set to unknown.",
                    )
                )
        elif field == ImportField.CONNECTED_AT:
            parsed = parse_date(value)
            if parsed:
                values["connected_at"] = parsed
            else:
                issues.append(
                    ImportIssue(
                        level="warning",
                        field="connected_at",
                        message=f"Couldn't read the date '{value}'; the default date will be used.",
                    )
                )
        elif field == ImportField.NOTES:
            notes.append(value if i == primary_notes else labelled)
        elif field == ImportField.EXTRA:
            extras.append(labelled)
        else:
            values.setdefault(field.value, value)

    row = ImportRow(
        row_number=row_number,
        source=values.pop("source", None),
        notes_summary="\n".join(notes + extras) or None,
        **values,
    )
    return row, issues


def check_row(row: ImportRow) -> tuple[ImportRow, list[ImportIssue]]:
    """Clean and validate a row. Runs on preview and again on commit, since
    the user may have edited the row in between."""
    data = row.model_dump()
    for key, value in data.items():
        if isinstance(value, str):
            data[key] = value.strip() or None
    issues: list[ImportIssue] = []

    if data["linkedin_url"]:
        data["linkedin_url"], issue = clean_linkedin_url(data["linkedin_url"])
        if issue:
            issues.append(issue)
    if data["email"] and not _looks_like_email(data["email"]):
        issues.append(
            ImportIssue(level="error", field="email", message=f"'{data['email']}' isn't a valid email address.")
        )
    for key, limit in _MAX_LENGTHS.items():
        if data[key] and len(data[key]) > limit:
            issues.append(
                ImportIssue(
                    level="error",
                    field=key,
                    message=f"{key.replace('_', ' ').capitalize()} is longer than {limit} characters.",
                )
            )
    if not any(data[k] for k in ("first_name", "last_name", "email", "linkedin_url")):
        issues.append(ImportIssue(level="error", message="Needs a name, email, or LinkedIn URL."))
    status = ConnectionStatus(data["status"])
    if data["connected_at"]:
        if status == ConnectionStatus.UNKNOWN:
            # A connected date with no status means they're connected.
            data["status"] = ConnectionStatus.CONNECTED
        elif status != ConnectionStatus.CONNECTED:
            label = status.value.replace("_", " ").capitalize()
            issues.append(
                ImportIssue(
                    level="error",
                    field="status",
                    message=(
                        f"Has a connected date but status says {label} — set the status to Connected or clear the date."
                    ),
                )
            )
    return ImportRow(**data), issues


# --- Duplicates --------------------------------------------------------------


def _linkedin_key(url: str) -> str:
    url = url.strip()
    if _looks_like_linkedin(url):
        if not re.match(r"^https?://", url, re.IGNORECASE):
            url = "https://" + url
        url = normalize_linkedin_url(url)
    return "linkedin:" + url.lower().rstrip("/")


def _match_keys(
    first: str | None,
    last: str | None,
    company: str | None,
    email: str | None,
    linkedin_url: str | None,
    include_name: bool,
) -> list[str]:
    keys = []
    if linkedin_url:
        keys.append(_linkedin_key(linkedin_url))
    if email:
        keys.append("email:" + email.strip().lower())
    if (include_name or not keys) and (first or last):
        keys.append("name:" + "|".join((v or "").strip().lower() for v in (first, last, company)))
    return keys


def _row_keys(row: ImportRow, include_name: bool) -> list[str]:
    return _match_keys(row.first_name, row.last_name, row.company, row.email, row.linkedin_url, include_name)


def _existing_keys(db: Session, user_id: UUID) -> dict[str, str]:
    seen: dict[str, str] = {}
    for c in list_connections(db, user_id):
        name = " ".join(filter(None, (c.first_name, c.last_name))) or c.email or c.linkedin_url
        for key in _match_keys(c.first_name, c.last_name, c.company, c.email, c.linkedin_url, True):
            seen.setdefault(key, f"Already in your connections as {name}.")
    return seen


def _find_duplicate(row: ImportRow, seen: dict[str, str]) -> str | None:
    """Match on LinkedIn URL or email; name + company only when the row has neither."""
    return next((seen[k] for k in _row_keys(row, include_name=False) if k in seen), None)


def _remember(row: ImportRow, seen: dict[str, str], description: str) -> None:
    for key in _row_keys(row, include_name=True):
        seen.setdefault(key, description)


# --- Entry points ------------------------------------------------------------


def preview_file(db: Session, user_id: UUID, filename: str, content: bytes) -> ImportPreviewResponse:
    headers, cells, row_numbers = split_header(read_sheet(filename, content))
    return remap(db, user_id, headers, cells, row_numbers, guess_mapping(headers, cells))


def remap(
    db: Session,
    user_id: UUID,
    headers: list[str],
    cells: list[list[str]],
    row_numbers: list[int],
    mapping: list[ImportField],
) -> ImportPreviewResponse:
    seen = _existing_keys(db, user_id)
    rows: list[ImportPreviewRow] = []
    for number, row_cells in zip(row_numbers, cells, strict=False):
        row, issues = build_row(headers, mapping, row_cells, number)
        row, check_issues = check_row(row)
        issues += check_issues
        duplicate_of = None
        if not any(i.level == "error" for i in issues):
            duplicate_of = _find_duplicate(row, seen)
            if duplicate_of is None:
                _remember(row, seen, f"Same person as row {number} of this sheet.")
        rows.append(ImportPreviewRow(**row.model_dump(), issues=issues, duplicate_of=duplicate_of))
    return ImportPreviewResponse(headers=headers, cells=cells, row_numbers=row_numbers, mapping=mapping, rows=rows)


def _payload_for(
    row: ImportRow,
    default_date: date,
    interaction_type: InteractionType,
    followup_months: int | None,
    now: datetime,
    user_tz: tzinfo,
) -> tuple[ConnectionCreate, datetime]:
    """Build the connection to create and the date its history starts at.

    A connected row is logged as one interaction on its connected date (or the
    default date, which then counts as the connected date too), with a
    follow-up ``followup_months`` later; past follow-ups are due now.
    """
    fields = row.model_dump(exclude={"row_number", "connected_at", "interaction_type"})
    if row.status != ConnectionStatus.CONNECTED:
        # Not connected: the default date doesn't apply; they were added now.
        return ConnectionCreate(**fields), now
    when = day_time(row.connected_at or default_date, now, user_tz)
    payload = ConnectionCreate(
        **fields,
        next_followup_at=add_months(when, followup_months) if followup_months else None,
        first_interaction=FirstInteraction(
            interaction_type=row.interaction_type or interaction_type,
            outreach_method=IMPORTED_OUTREACH_METHOD,
            interaction_date=when,
        ),
    )
    return payload, when


def commit_import(
    db: Session,
    user_id: UUID,
    rows: list[ImportRow],
    default_date: date,
    interaction_type: InteractionType = InteractionType.LINKEDIN,
    followup_months: int | None = 6,
    user_tz: tzinfo = UTC,
) -> ImportCommitResponse:
    seen = _existing_keys(db, user_id)
    now = datetime.now(UTC)
    results: list[ImportRowResult] = []

    for submitted in rows:
        row, issues = check_row(submitted)
        errors = [i.message for i in issues if i.level == "error"]
        if errors:
            results.append(ImportRowResult(row_number=row.row_number, outcome="failed", message=" ".join(errors)))
            continue
        duplicate_of = _find_duplicate(row, seen)
        if duplicate_of:
            results.append(ImportRowResult(row_number=row.row_number, outcome="duplicate", message=duplicate_of))
            continue

        try:
            payload, when = _payload_for(row, default_date, interaction_type, followup_months, now, user_tz)
            connection = create_connection(db, user_id, payload, added_at=when, user_tz=user_tz)
        except ValidationError as exc:
            message = "; ".join(e["msg"] for e in exc.errors())
            results.append(ImportRowResult(row_number=row.row_number, outcome="failed", message=message))
            continue
        except IntegrityError:
            db.rollback()
            results.append(
                ImportRowResult(
                    row_number=row.row_number,
                    outcome="failed",
                    message="Conflicts with an existing connection.",
                )
            )
            continue

        _remember(row, seen, f"Same person as row {row.row_number} of this import.")
        results.append(ImportRowResult(row_number=row.row_number, outcome="created", connection_id=connection.id))

    return ImportCommitResponse(
        created=sum(r.outcome == "created" for r in results),
        duplicates=sum(r.outcome == "duplicate" for r in results),
        failed=sum(r.outcome == "failed" for r in results),
        results=results,
    )
