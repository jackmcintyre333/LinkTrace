from datetime import UTC, datetime, timedelta

# Two years, plus a day of slack: the UI schedules for 09:00 in the user's
# time zone, which on the last allowed day can land just past 730 x 24h.
MAX_FOLLOWUP_AHEAD = timedelta(days=731)
# A day of slack on "not in the future": the user's "today" can be ahead of UTC.
MAX_INTERACTION_AHEAD = timedelta(days=1)


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def due_now_if_past(value: datetime | None) -> datetime | None:
    """A follow-up whose date has passed is stored as due now.

    The reminder worker only emails follow-ups that come due after the user
    confirmed emails, so "now" (rather than the past date) makes the next
    worker run send it.
    """
    if value is None:
        return None
    return max(_utc(value), datetime.now(UTC))


def check_followup(value: datetime | None) -> datetime | None:
    """Store past follow-ups as now; reject ones absurdly far out. None means no reminder."""
    if value is None:
        return None
    when = due_now_if_past(value)
    if when > datetime.now(UTC) + MAX_FOLLOWUP_AHEAD:
        raise ValueError("follow-up can be at most 2 years ahead")
    return when


def check_interaction_date(value: datetime | None) -> datetime | None:
    """Interactions can be backdated to any past date, but not logged in the future."""
    if value is None:
        return None
    when = _utc(value)
    if when > datetime.now(UTC) + MAX_INTERACTION_AHEAD:
        raise ValueError("interaction date can't be in the future")
    return when
