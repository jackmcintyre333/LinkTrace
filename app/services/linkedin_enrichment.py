import re
from urllib.parse import urlparse

import httpx

from app.config import settings
from app.db.redis_client import OptionalRedis
from app.schemas.connection import LinkedInEnrichResponse

# Profiles change slowly and each lookup can cost money. Bump the "v1" in the
# key if the cached response shape changes, so old entries are ignored.
CACHE_TTL_SECONDS = 7 * 24 * 60 * 60
CACHE_KEY_PREFIX = "linktrace:enrich:v1:"


LINKEDIN_PROFILE_PATTERN = re.compile(
    r"^https?://(www\.)?linkedin\.com/in/[\w\-%.]+/?$",
    re.IGNORECASE,
)


def normalize_linkedin_url(url: str) -> str:
    parsed = urlparse(str(url).strip())
    path = parsed.path.rstrip("/")
    return f"https://www.linkedin.com{path}"


def validate_linkedin_url(url: str) -> bool:
    return bool(LINKEDIN_PROFILE_PATTERN.match(normalize_linkedin_url(url)))


def slug_from_linkedin_url(url: str) -> str | None:
    match = re.search(r"/in/([\w\-%.]+)", url, re.IGNORECASE)
    return match.group(1).replace("-", " ").title() if match else None


async def enrich_from_linkedin(url: str, redis: OptionalRedis) -> LinkedInEnrichResponse:
    normalized = normalize_linkedin_url(url)
    if not validate_linkedin_url(normalized):
        return LinkedInEnrichResponse(
            linkedin_url=normalized,
            enriched=False,
            message="URL does not look like a LinkedIn profile (/in/username).",
        )

    if settings.linkedin_enrichment_api_url:
        return await _enrich_cached(normalized, redis)

    slug_name = slug_from_linkedin_url(normalized)
    parts = slug_name.split() if slug_name else []
    first_name = parts[0] if parts else None
    last_name = " ".join(parts[1:]) if len(parts) > 1 else None

    return LinkedInEnrichResponse(
        linkedin_url=normalized,
        first_name=first_name,
        last_name=last_name,
        enriched=False,
        message=(
            "No enrichment API configured. Set LINKEDIN_ENRICHMENT_API_URL and "
            "LINKEDIN_ENRICHMENT_API_KEY for full profile data, or enter details manually."
        ),
    )


async def _enrich_cached(linkedin_url: str, redis: OptionalRedis) -> LinkedInEnrichResponse:
    """Cache-aside: try Redis, else call the API and store the result.

    Shared across users: a public profile looks the same to everyone. Only
    successful lookups are stored; a failure raises before the write, so it
    is retried next time instead of being remembered for a week.
    """
    key = CACHE_KEY_PREFIX + linkedin_url
    cached = await redis.run(lambda r: r.get(key))
    if cached is not None:
        return LinkedInEnrichResponse.model_validate_json(cached)

    result = await _enrich_via_api(linkedin_url)
    if result.enriched:
        await redis.run(lambda r: r.set(key, result.model_dump_json(), ex=CACHE_TTL_SECONDS))
    return result


async def _enrich_via_api(linkedin_url: str) -> LinkedInEnrichResponse:
    headers = {}
    if settings.linkedin_enrichment_api_key:
        headers["Authorization"] = f"Bearer {settings.linkedin_enrichment_api_key}"

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            settings.linkedin_enrichment_api_url,
            json={"linkedin_url": linkedin_url},
            headers=headers,
        )
        response.raise_for_status()
        data = response.json()

    return LinkedInEnrichResponse(
        linkedin_url=linkedin_url,
        first_name=data.get("first_name"),
        last_name=data.get("last_name"),
        email=data.get("email"),
        phone_number=data.get("phone_number"),
        job_title=data.get("job_title"),
        company=data.get("company"),
        enriched=True,
        message="Profile enriched via external API.",
    )
