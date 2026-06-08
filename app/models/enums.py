import enum


class ConnectionStatus(str, enum.Enum):
    NOT_CONNECTED = "not_connected"
    CONNECTED = "connected"
    PENDING = "pending"


class InteractionType(str, enum.Enum):
    OUTREACH = "outreach"
    CALL = "call"
    MEETING = "meeting"
    MESSAGE = "message"
    LINKEDIN = "linkedin"
    EMAIL = "email"
    OTHER = "other"


class InteractionDirection(str, enum.Enum):
    OUTBOUND = "outbound"
    INBOUND = "inbound"
