from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.deps import configure_session_factory
from app.config import settings
from app.api.routes import auth, connections, imports, notifications, reminders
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

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(imports.router)
    app.include_router(connections.router)
    app.include_router(reminders.router)
    app.include_router(notifications.router)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
