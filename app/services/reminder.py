import calendar
from datetime import UTC, date, datetime, time

from app.config import settings


def add_months(when: datetime, months: int) -> datetime:
    """Calendar months, clamped to the month's end (Jan 31 + 1 month = Feb 28/29)."""
    years, month_index = divmod(when.month - 1 + months, 12)
    year, month = when.year + years, month_index + 1
    return when.replace(year=year, month=month, day=min(when.day, calendar.monthrange(year, month)[1]))


def default_followup_date(from_dt: datetime | None = None) -> datetime:
    base = from_dt or datetime.now(UTC)
    if base.tzinfo is None:
        base = base.replace(tzinfo=UTC)
    return add_months(base, settings.followup_months)


def day_time(day: date, now: datetime | None = None) -> datetime:
    """The moment a date-only event (a connected date) is recorded at.

    Noon UTC keeps the date on the same calendar day in US and European time
    zones; today (or later) is recorded as now so it never lands in the future
    or before entries made earlier today.
    """
    now = now or datetime.now(UTC)
    if day >= now.date():
        return now
    return datetime.combine(day, time(12), tzinfo=UTC)
