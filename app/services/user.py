from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.google import GoogleIdentity
from app.auth.password import hash_password, verify_password
from app.models.user import User
from app.schemas.auth import UserRegister


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email))


def create_user(db: Session, payload: UserRegister) -> User:
    user = User(
        email=payload.email.lower(),
        password_hash=hash_password(payload.password),
        first_name=payload.first_name,
        last_name=payload.last_name,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db: Session, email: str, password: str) -> User | None:
    user = get_user_by_email(db, email.lower())
    # Google-only accounts have no password to check.
    if user is None or user.password_hash is None or not verify_password(password, user.password_hash):
        return None
    return user


class GoogleAccountConflict(Exception):
    """The email's account is already linked to a different Google account."""


def get_or_create_google_user(db: Session, identity: GoogleIdentity) -> tuple[User, bool]:
    """Find the user for a verified Google sign-in, linking or creating one. Returns (user, created)."""
    user = db.scalar(select(User).where(User.google_sub == identity.sub))
    if user is not None:
        return user, False

    # Google has verified this email, so it is safe to link an existing
    # password account to it.
    user = get_user_by_email(db, identity.email)
    if user is not None:
        if user.google_sub is not None:
            raise GoogleAccountConflict
        user.google_sub = identity.sub
        user.first_name = user.first_name or identity.first_name
        user.last_name = user.last_name or identity.last_name
        db.commit()
        return user, False

    user = User(
        email=identity.email,
        password_hash=None,
        google_sub=identity.sub,
        first_name=identity.first_name,
        last_name=identity.last_name,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user, True
