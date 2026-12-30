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
from app.schemas.auth import ForgotPasswordRequest, UserLogin


@dataclass(frozen=True)
class Limit:
    name: str
    max_requests: int
    window_seconds: int


# Password guessing against one account from one client. Keyed on the pair,
# not the email alone: a per-email counter let anyone lock any user out of
# login by sending ~10 bad passwords for their address.
LOGIN_PER_EMAIL = Limit("login-email", 10, 15 * 60)
# One client trying many accounts.
LOGIN_PER_IP = Limit("login-ip", 30, 60)
# Each enrich call can hit a paid outside API. Accounts are free, so the
# per-user limit alone is multiplied by however many accounts one person
# registers; the per-IP and global limits cap that.
ENRICH_PER_USER = Limit("enrich-user", 30, 60 * 60)
ENRICH_PER_IP = Limit("enrich-ip", 60, 60 * 60)
ENRICH_TOTAL = Limit("enrich-total", 1000, 60 * 60)
# Account creation from one client (also slows probing which emails exist).
REGISTER_PER_IP = Limit("register-ip", 10, 60 * 60)
# Each forgot-password call can send an email: cap mail-bombing one inbox
# and one client spraying many addresses.
FORGOT_PASSWORD_PER_EMAIL = Limit("forgot-email", 3, 60 * 60)
FORGOT_PASSWORD_PER_IP = Limit("forgot-ip", 10, 60 * 60)
# Guessing the current password with a stolen session.
CHANGE_PASSWORD_PER_USER = Limit("change-password-user", 5, 15 * 60)
# Each subscribe call can send a confirmation email.
SUBSCRIBE_PER_USER = Limit("subscribe-user", 3, 60 * 60)
# Guessing coupon codes (each try is a Stripe API call).
CHECKOUT_PER_USER = Limit("checkout-user", 20, 60 * 60)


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


def client_ip(request: Request) -> str:
    # request.client.host is the real client: uvicorn resolves it from
    # X-Forwarded-For (see FORWARDED_ALLOW_IPS in the Dockerfile).
    return request.client.host if request.client else "unknown"


async def limit_login(payload: UserLogin, request: Request, redis: RedisDep) -> None:
    ip = client_ip(request)
    await check(redis, LOGIN_PER_IP, ip)
    await check(redis, LOGIN_PER_EMAIL, f"{payload.email.strip().lower()}:{ip}")


async def limit_google(request: Request, redis: RedisDep) -> None:
    # Guessing isn't possible (tokens are signed by Google), but each call
    # can create an account and may fetch Google's keys.
    await check(redis, LOGIN_PER_IP, client_ip(request))


async def limit_register(request: Request, redis: RedisDep) -> None:
    await check(redis, REGISTER_PER_IP, client_ip(request))


async def limit_forgot_password(payload: ForgotPasswordRequest, request: Request, redis: RedisDep) -> None:
    await check(redis, FORGOT_PASSWORD_PER_IP, client_ip(request))
    await check(redis, FORGOT_PASSWORD_PER_EMAIL, payload.email.strip().lower())


async def limit_change_password(user_id: CurrentUserId, redis: RedisDep) -> None:
    await check(redis, CHANGE_PASSWORD_PER_USER, str(user_id))


async def limit_subscribe(user_id: CurrentUserId, redis: RedisDep) -> None:
    await check(redis, SUBSCRIBE_PER_USER, str(user_id))


async def limit_checkout(user_id: CurrentUserId, redis: RedisDep) -> None:
    await check(redis, CHECKOUT_PER_USER, str(user_id))


async def limit_enrich(user_id: CurrentUserId, request: Request, redis: RedisDep) -> None:
    await check(redis, ENRICH_PER_USER, str(user_id))
    await check(redis, ENRICH_PER_IP, client_ip(request))
    await check(redis, ENRICH_TOTAL, "all")
