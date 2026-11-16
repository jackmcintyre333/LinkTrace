"""Optional Redis connection.

Redis only holds data that is safe to lose: rate-limit counters and cached
enrichment results. Postgres is the source of truth. If REDIS_URL is unset or
Redis is unreachable, ``OptionalRedis.run`` returns None and callers carry on
without it, so a Redis outage never takes the API down.
"""

import logging
import time
from collections.abc import Awaitable, Callable
from typing import TypeVar

from redis.asyncio import Redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

T = TypeVar("T")

# After a failure, skip Redis for this long instead of making every request
# wait out a connection timeout while it is down.
COOLDOWN_SECONDS = 5.0


def redis_from_url(url: str) -> Redis:
    # Short timeouts: a slow Redis should cost a request milliseconds, not
    # seconds. decode_responses gives back str instead of bytes.
    return Redis.from_url(
        url,
        socket_connect_timeout=0.5,
        socket_timeout=0.5,
        decode_responses=True,
    )


class OptionalRedis:
    def __init__(self, client: Redis | None) -> None:
        self.client = client
        self._skip_until = 0.0

    @property
    def enabled(self) -> bool:
        return self.client is not None

    async def run(self, op: Callable[[Redis], Awaitable[T]]) -> T | None:
        """Run ``op`` against Redis, or return None if Redis is off or failing."""
        if self.client is None or time.monotonic() < self._skip_until:
            return None
        try:
            return await op(self.client)
        except RedisError as exc:
            self._skip_until = time.monotonic() + COOLDOWN_SECONDS
            logger.warning("Redis unavailable, continuing without it: %s", exc)
            return None

    async def status(self) -> str:
        if self.client is None:
            return "disabled"
        return "ok" if await self.run(lambda r: r.ping()) else "down"

    async def close(self) -> None:
        if self.client is not None:
            await self.client.aclose()
