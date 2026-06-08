from datetime import UTC, datetime, timedelta

from app.config import settings


def default_followup_date(from_dt: datetime | None = None) -> datetime:
    base = from_dt or datetime.now(UTC)
    if base.tzinfo is None:
        base = base.replace(tzinfo=UTC)
    return base + timedelta(days=settings.followup_days)
