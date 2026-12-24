"""Subscription rules: who may write, which price a new subscriber gets, founding spots."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models.user import User

FOUNDING_LIMIT = 1000
TRIAL_DAYS = 14
# Statuses that keep full access. past_due keeps it while Stripe retries the card.
LIVE_STATUSES = frozenset({"trialing", "active", "past_due"})


def billing_enabled() -> bool:
    return bool(settings.stripe_secret_key)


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
