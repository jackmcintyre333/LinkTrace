from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/linktrace"
    secret_key: str = "change-me-in-production-use-openssl-rand-hex-32"
    access_token_expire_minutes: int = 60 * 24 * 7
    followup_days: int = 180
    linkedin_enrichment_api_url: str | None = None
    linkedin_enrichment_api_key: str | None = None
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"


settings = Settings()
