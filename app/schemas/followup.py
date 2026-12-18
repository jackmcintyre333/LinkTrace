from datetime import UTC, datetime, timedelta

# Two years, plus a day of slack: the UI schedules for 09:00 in the user's
# time zone, which on the last allowed day can land just past 730 x 24h.
MAX_FOLLOWUP_AHEAD = timedelta(days=731)


def check_followup(value: datetime | None) -> datetime | None:
    """Reject follow-ups in the past or absurdly far out. None means no reminder."""
    if value is None:
        return None
    when = value if value.tzinfo else value.replace(tzinfo=UTC)
    now = datetime.now(UTC)
    if when <= now:
        raise ValueError("follow-up must be in the future")
    if when > now + MAX_FOLLOWUP_AHEAD:
        raise ValueError("follow-up can be at most 2 years ahead")
    return value
