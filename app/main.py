import os
from contextlib import asynccontextmanager
from typing import Generator

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, HttpUrl
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from .models import Base, LinkCheck

DEFAULT_DATABASE_URL = "postgresql+psycopg://postgres@localhost:5432/linktrace"


class LinkCheckCreate(BaseModel):
    url: HttpUrl


class LinkCheckResponse(BaseModel):
    id: int
    url: str


def create_app(database_url: str | None = None) -> FastAPI:
    resolved_database_url = database_url or os.getenv("DATABASE_URL", DEFAULT_DATABASE_URL)

    engine_kwargs = {}
    if resolved_database_url.startswith("sqlite"):
        engine_kwargs["connect_args"] = {"check_same_thread": False}

    engine = create_engine(resolved_database_url, **engine_kwargs)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        Base.metadata.create_all(bind=engine)
        yield

    app = FastAPI(title="LinkTrace", lifespan=lifespan)

    def get_db() -> Generator[Session, None, None]:
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/link-checks", response_model=LinkCheckResponse)
    def create_link_check(payload: LinkCheckCreate, db: Session = Depends(get_db)) -> LinkCheckResponse:
        record = LinkCheck(url=str(payload.url))
        try:
            db.add(record)
            db.commit()
            db.refresh(record)
        except SQLAlchemyError as exc:
            db.rollback()
            raise HTTPException(status_code=500, detail="Database write failed") from exc
        return LinkCheckResponse(id=record.id, url=record.url)

    return app


app = create_app()
