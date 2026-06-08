import re
from urllib.parse import urlparse

import httpx

from app.config import settings
from app.schemas.connection import LinkedInEnrichResponse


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


async def enrich_from_linkedin(url: str) -> LinkedInEnrichResponse:
    normalized = normalize_linkedin_url(url)
    if not validate_linkedin_url(normalized):
        return LinkedInEnrichResponse(
            linkedin_url=normalized,
            enriched=False,
            message="URL does not look like a LinkedIn profile (/in/username).",
        )

    if settings.linkedin_enrichment_api_url:
        return await _enrich_via_api(normalized)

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
