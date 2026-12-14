"""Business events for product analytics.

Each call writes one JSON line to stdout. In production Fluent Bit ships
stdout to CloudWatch Logs and the dashboard counts events with Logs Insights,
so there is no analytics service to run or pay for. See
docs/analytics-events.md for the event catalogue.

Rules: never put personal data (emails, names, message text) in an event, and
never let analytics break the request that emitted it.
"""

import json
import sys
from datetime import UTC, datetime


def emit(event: str, **props: object) -> None:
    try:
        record = {
            "type": "business_event",
            "event": event,
            "ts": datetime.now(UTC).isoformat(timespec="seconds"),
            **props,
        }
        line = json.dumps(record, default=str, separators=(",", ":"))
        # Looked up per call so test capture and stream redirection both work.
        sys.stdout.write(line + "\n")
        sys.stdout.flush()
    except Exception:  # noqa: BLE001 - analytics must never fail a request
        pass
