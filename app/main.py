from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.deps import configure_session_factory
from app.api.routes import auth, connections, reminders
from app.db.session import build_session_factory, create_engine_for_url, init_db

## Initialize the FAST API app
def create_app(database_url: str | None = None) -> FastAPI:
    engine = create_engine_for_url(database_url)
    session_factory = build_session_factory(engine)
    configure_session_factory(session_factory)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        init_db(engine)
        yield

    app = FastAPI(
        title="LinkTrace",
        description="Personal networking CRM — track connections, interactions, and follow-up reminders.",
        lifespan=lifespan,
    )

    app.include_router(auth.router)
    app.include_router(connections.router)
    app.include_router(reminders.router)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
