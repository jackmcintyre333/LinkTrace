import os
from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.models.base import Base


def get_database_url() -> str:
    return os.getenv("DATABASE_URL", settings.database_url)


def create_engine_for_url(database_url: str | None = None):
    url = database_url or get_database_url()
    engine_kwargs: dict = {}
    if url.startswith("sqlite"):
        engine_kwargs["connect_args"] = {"check_same_thread": False}
    else:
        # Recycle before typical cloud load-balancer idle timeouts and verify
        # the socket before handing a connection to a request.
        engine_kwargs["pool_pre_ping"] = True
        engine_kwargs["pool_recycle"] = 300
    return create_engine(url, **engine_kwargs)


def init_db(engine) -> None:
    """Create tables directly from the ORM metadata.

    This is a convenience for SQLite (local scratch runs and the test suite).
    On a real database the schema is owned by Alembic: calling ``create_all``
    there would build tables behind Alembic's back, leaving ``alembic_version``
    empty so the next ``alembic upgrade head`` fails on already-existing
    relations. Set ``DB_AUTO_CREATE=1`` to force it anyway.
    """
    force = os.getenv("DB_AUTO_CREATE", "").lower() in {"1", "true", "yes"}
    if engine.dialect.name == "sqlite" or force:
        Base.metadata.create_all(bind=engine)


def build_session_factory(engine):
    return sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db(session_factory) -> Generator[Session, None, None]:
    db = session_factory()
    try:
        yield db
    finally:
        db.close()
