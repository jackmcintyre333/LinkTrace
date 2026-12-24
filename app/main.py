from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from redis.asyncio import Redis
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.deps import configure_redis, configure_session_factory
from app.config import settings
from app.api.routes import auth, billing, connections, imports, notifications, reminders
from app.db.redis_client import OptionalRedis, redis_from_url
from app.db.session import build_session_factory, create_engine_for_url, init_db


class SecurityHeadersMiddleware:
    """Headers every api response should carry. Responses are per-user data, so
    nothing may be cached unless a route says otherwise."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
                headers.setdefault("Cache-Control", "no-store")
            await send(message)

        await self.app(scope, receive, send_with_headers)


## Initialize the FAST API app
def create_app(database_url: str | None = None, redis_client: Redis | None = None) -> FastAPI:
    engine = create_engine_for_url(database_url)
    session_factory = build_session_factory(engine)
    configure_session_factory(session_factory)
    if redis_client is None and settings.redis_url:
        redis_client = redis_from_url(settings.redis_url)
    redis = OptionalRedis(redis_client)
    configure_redis(redis)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        init_db(engine)
        yield
        await redis.close()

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

    app.add_middleware(SecurityHeadersMiddleware)

    app.include_router(auth.router)
    app.include_router(imports.router)
    app.include_router(connections.router)
    app.include_router(reminders.router)
    app.include_router(notifications.router)
    app.include_router(billing.router)

    # Always 200 while the API itself is up: Redis is optional, so a Redis
    # outage must not fail the k8s probes and restart healthy pods.
    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok", "redis": await redis.status()}

    return app


app = create_app()
