from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/linktrace"
    secret_key: str = "change-me-in-production-use-openssl-rand-hex-32"
    access_token_expire_minutes: int = 60 * 24 * 7
    # Send the session cookie over HTTPS only. Browsers treat http://localhost
    # as secure, but Safari doesn't: set False for plain-HTTP local dev there.
    session_cookie_secure: bool = True
    # OAuth client ID from Google Cloud Console (a "Web application" client).
    # Without it, "Sign in with Google" is hidden and /auth/google refuses.
    google_client_id: str | None = None
    # Default follow-up, in calendar months after the connected/interaction date.
    followup_months: int = 6
    linkedin_enrichment_api_url: str | None = None
    linkedin_enrichment_api_key: str | None = None
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Reminder emails. Without RESEND_API_KEY emails are logged, not sent.
    resend_api_key: str | None = None
    email_from: str = "LinkTrace <onboarding@resend.dev>"
    app_base_url: str = "http://localhost:5173"
    email_confirm_token_hours: int = 48
    password_reset_token_minutes: int = 30
    reminder_worker_interval_seconds: int = 900
    reminder_max_attempts: int = 5
    # Reminder emails one user can get per rolling 24 hours. Extra due
    # reminders stay queued for a later run, so they are delayed, not lost.
    reminder_max_per_user_per_day: int = 25
    # Optional. Without it, rate limiting and the enrichment cache are off.
    redis_url: str | None = None
    # Subscriptions. Billing is on only when all four of the first settings
    # are set; otherwise no checkout and nobody is blocked from writing
    # (local dev, tests, CI, load tests).
    stripe_secret_key: str | None = None
    stripe_webhook_secret: str | None = None
    stripe_price_founding: str | None = None
    stripe_price_standard: str | None = None
    # Stripe Tax: adds sales tax at checkout where you are registered.
    stripe_automatic_tax: bool = False


settings = Settings()
