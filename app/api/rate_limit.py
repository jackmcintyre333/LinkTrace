"""Fixed-window rate limits, counted in Redis.

Each rule keeps one counter per subject, e.g.
``linktrace:rl:login-email:sam@example.com``. The first request in a window
creates the key and gives it an expiry; later ones only INCR it. When the key
expires the window resets. INCR is atomic, so the count stays right across
any number of API replicas, which an in-process counter could not do.

If Redis is off or down, requests are let through: losing rate limiting for
a while is better than losing logins.
"""

from dataclasses import dataclass

from fastapi import HTTPException, Request, status

from app.api.deps import CurrentUserId, RedisDep
from app.db.redis_client import OptionalRedis
from app.schemas.auth import UserLogin


@dataclass(frozen=True)
class Limit:
    name: str
    max_requests: int
    window_seconds: int


# Password guessing against one account, from anywhere.
LOGIN_PER_EMAIL = Limit("login-email", 10, 15 * 60)
# One client trying many accounts.
LOGIN_PER_IP = Limit("login-ip", 30, 60)
# Each enrich call can hit a paid outside API.
ENRICH_PER_USER = Limit("enrich-user", 30, 60 * 60)


async def check(redis: OptionalRedis, limit: Limit, subject: str) -> None:
    """Count one request against ``limit``; raise 429 once it is exceeded."""
    key = f"linktrace:rl:{limit.name}:{subject}"

    async def hit(r):
        # One round trip. MULTI/EXEC runs the three commands together, and
        # EXPIRE NX only sets the expiry on the window's first request, so
        # later requests don't push the reset further away.
        async with r.pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, limit.window_seconds, nx=True)
            pipe.ttl(key)
            count, _, ttl = await pipe.execute()
        return count, ttl

    result = await redis.run(hit)
    if result is None:
        return
    count, ttl = result
    if count > limit.max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Try again later.",
            headers={"Retry-After": str(max(ttl, 1))},
        )


async def limit_login(payload: UserLogin, request: Request, redis: RedisDep) -> None:
    # request.client.host is the real client: uvicorn resolves it from
    # X-Forwarded-For (see FORWARDED_ALLOW_IPS in the Dockerfile).
    ip = request.client.host if request.client else "unknown"
    await check(redis, LOGIN_PER_IP, ip)
    await check(redis, LOGIN_PER_EMAIL, payload.email.strip().lower())


async def limit_enrich(user_id: CurrentUserId, redis: RedisDep) -> None:
    await check(redis, ENRICH_PER_USER, str(user_id))
