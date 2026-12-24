"""Subscription rules: who may write, which price a new subscriber gets, founding spots."""

from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import analytics
from app.config import settings
from app.models.stripe_event import StripeEvent
from app.models.user import User
from app.services import stripe_gateway

FOUNDING_LIMIT = 1000
TRIAL_DAYS = 14
# Statuses that keep full access. past_due keeps it while Stripe retries the card.
LIVE_STATUSES = frozenset({"trialing", "active", "past_due"})


def billing_enabled() -> bool:
    """On only when every Stripe setting is present, so a half-done setup never blocks anyone."""
    return all(
        (
            settings.stripe_secret_key,
            settings.stripe_webhook_secret,
            settings.stripe_price_founding,
            settings.stripe_price_standard,
        )
    )


def is_live(user: User) -> bool:
    return user.subscription_status in LIVE_STATUSES


def founding_remaining(db: Session) -> int:
    """Spots left at the founding price. A spot is held only while its subscription is live."""
    taken = db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.is_founding_member.is_(True), User.subscription_status.in_(LIVE_STATUSES))
    )
    return max(0, FOUNDING_LIMIT - (taken or 0))


def choose_price(db: Session) -> str:
    if founding_remaining(db) > 0:
        return settings.stripe_price_founding
    return settings.stripe_price_standard


SUBSCRIPTION_EVENTS = frozenset(
    {"customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"}
)


def _from_unix(value: int | None) -> datetime | None:
    return datetime.fromtimestamp(value, UTC) if value else None


def apply_subscription(db: Session, sub: dict) -> User | None:
    """Copy a Stripe subscription onto its user. Unknown customers are ignored."""
    user = db.scalar(select(User).where(User.stripe_customer_id == sub["customer"]))
    if user is None:
        return None
    previous = user.subscription_status
    items = sub.get("items", {}).get("data") or [{}]
    user.stripe_subscription_id = sub["id"]
    user.subscription_status = sub["status"]
    user.cancel_at_period_end = bool(sub.get("cancel_at_period_end"))
    user.trial_ends_at = _from_unix(sub.get("trial_end"))
    user.current_period_end = _from_unix(items[0].get("current_period_end"))
    user.is_founding_member = (items[0].get("price") or {}).get("id") == settings.stripe_price_founding
    db.commit()

    if previous is None and user.subscription_status == "trialing":
        analytics.emit("trial_started", user_id=user.id, founding=user.is_founding_member)
    elif previous != "active" and user.subscription_status == "active":
        analytics.emit("subscription_activated", user_id=user.id, founding=user.is_founding_member)
    elif previous != "canceled" and user.subscription_status == "canceled":
        analytics.emit("subscription_canceled", user_id=user.id)
    return user


def handle_event(db: Session, event: dict) -> None:
    """Process a verified webhook event once.

    The event's own copy of the subscription may be stale (events can arrive
    out of order), so the current state is fetched from Stripe instead.
    """
    if event["type"] not in SUBSCRIPTION_EVENTS:
        return
    db.add(StripeEvent(id=event["id"], type=event["type"]))
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return  # already handled
    subscription = stripe_gateway.retrieve_subscription(event["data"]["object"]["id"])
    apply_subscription(db, subscription)
    db.commit()
