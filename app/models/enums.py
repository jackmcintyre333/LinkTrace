import enum


class ConnectionStatus(str, enum.Enum):
    NOT_CONNECTED = "not_connected"
    CONNECTED = "connected"
    PENDING = "pending"
    # Only set by spreadsheet import when a row's status is blank. Users can't
    # pick it; it's shown as "needs info" until they choose a real status.
    UNKNOWN = "unknown"


class InteractionType(str, enum.Enum):
    OUTREACH = "outreach"
    CALL = "call"
    MEETING = "meeting"
    MESSAGE = "message"
    LINKEDIN = "linkedin"
    EMAIL = "email"
    OTHER = "other"
    # Written by the API whenever a connection's status changes outside of a
    # logged interaction. Clients cannot submit this type themselves.
    STATUS_CHANGE = "status_change"


class InteractionDirection(str, enum.Enum):
    OUTBOUND = "outbound"
    INBOUND = "inbound"


class NotificationStatus(str, enum.Enum):
    PENDING = "pending"
    SENT = "sent"
    FAILED = "failed"
    # The follow-up was rescheduled, deleted, or the user unsubscribed before
    # the email went out.
    SKIPPED = "skipped"
