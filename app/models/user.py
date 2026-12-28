import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, uuid_pk


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = uuid_pk()
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    # Null for accounts that only ever signed in with Google.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    # Google's stable account id ("sub"). Matched before email, because a
    # Google account's email can change.
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True)
    first_name: Mapped[str | None] = mapped_column(String(100))
    last_name: Mapped[str | None] = mapped_column(String(100))

    # Double opt-in: reminder emails go out only when the user asked for them
    # (enabled) AND clicked the confirmation link (confirmed_at is set).
    email_notifications_enabled: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )
    email_notifications_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Copied into every access token. Bumping it (logout) revokes every token
    # issued before, which a stateless JWT can't do on its own.
    token_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

    # Set when the user finishes or skips the first-run tour; null means show it.
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # A mirror of the user's Stripe subscription, kept current by the webhook.
    # subscription_status holds Stripe's value as-is (trialing, active,
    # past_due, canceled, ...); None means no subscription was ever started.
    stripe_customer_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    stripe_subscription_id: Mapped[str | None] = mapped_column(String(255))
    subscription_status: Mapped[str | None] = mapped_column(String(32))
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    # True while the subscription is on the founding price ($4.99/mo for life).
    is_founding_member: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)

    @property
    def has_password(self) -> bool:
        return self.password_hash is not None

    # passive_deletes hands child cleanup to the database's ON DELETE CASCADE.
    # Without it, deleting a user makes SQLAlchemy first UPDATE every child row
    # to user_id = NULL, which violates NOT NULL and the append-only trigger.
    connections = relationship("Connection", back_populates="user", cascade="all, delete", passive_deletes=True)
    interactions = relationship("Interaction", back_populates="user", cascade="all, delete", passive_deletes=True)
