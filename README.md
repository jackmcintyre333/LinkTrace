# LinkTrace

Backend-first personal networking CRM. Track connections, interaction history, follow-up reminders, and optional LinkedIn profile enrichment.

## Stack

- **FastAPI** — REST API with OpenAPI docs at `/docs`
- **PostgreSQL** — primary database
- **SQLAlchemy 2** — ORM
- **Alembic** — migrations
- **JWT** — authentication

## Data model

| Table | Purpose |
|-------|---------|
| `users` | Account + auth |
| `connections` | People in your network (soft-deleted, not destroyed) |
| `interactions` | Auditable timeline of outreach and conversations |

When a connection’s status becomes **connected**, `next_followup_at` is set automatically to 180 days out (configurable via `FOLLOWUP_DAYS`). Logging an interaction updates `last_contacted_at` and reschedules follow-up unless you pass a custom `followup_reminder_date`.

## Run locally

```powershell
cd LinkTrace
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

# Database (pick one)
docker compose up -d          # Postgres with user/password/db = postgres/postgres/linktrace
copy .env.example .env        # DATABASE_URL must include the password (see .env.example)

py -m alembic upgrade head
py -m uvicorn app.main:app --reload
```

### `fe_sendauth: no password supplied`

Postgres is reachable but your connection string has no password. Fix:

1. Copy `.env.example` to `.env` (or set `DATABASE_URL` in the shell).
2. Use the format `postgresql+psycopg://USER:PASSWORD@localhost:5432/linktrace`.

If you use **Docker** from this repo, the URL is already correct in `.env.example`. If you use an **existing** Postgres install, replace `postgres` in the password segment with your real password.

If port 5432 is already taken by another Postgres instance, stop that service or change the port in `docker-compose.yml` and update `DATABASE_URL` accordingly.

## Run with Docker (full stack)

Requires **Docker Desktop** running.

```powershell
# Build and start API + Postgres
docker compose up --build

# API docs: http://localhost:8000/docs
```

Services:
| Service | Purpose |
|---------|---------|
| `db` | Postgres 16 |
| `api` | FastAPI app (runs migrations on startup) |

### Run tests inside Docker

```powershell
# Full test pipeline (build, start API, pytest + smoke test)
.\scripts\docker_test.ps1

# Or step by step:
docker compose up -d --build db api
docker compose --profile test run --rm test    # unit tests (pytest)
docker compose --profile test run --rm smoke   # API smoke tests
```

### Stop and clean up

```powershell
# Stop containers
docker compose down

# Stop containers + delete database volume + remove built images
docker compose --profile test down -v --rmi local --remove-orphans
```

### View running containers and images

```powershell
docker compose ps
docker ps
docker images
```

## CI (GitHub Actions)

On every push/PR, `.github/workflows/ci.yml`:

1. Builds Docker images from `Dockerfile`
2. Starts `db` + `api`
3. Runs `pytest` in a test container
4. Runs `scripts/smoke_test.py` against the API
5. Tears down containers, volumes, and local images


API docs: http://127.0.0.1:8000/docs

## API overview

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/auth/register` | No | Create account |
| POST | `/auth/login` | No | Get JWT |
| GET | `/auth/me` | Yes | Current user |
| POST | `/connections` | Yes | Add connection |
| GET | `/connections` | Yes | List connections |
| GET | `/connections/{id}` | Yes | Get connection |
| PUT | `/connections/{id}` | Yes | Update (status → connected schedules follow-up) |
| DELETE | `/connections/{id}` | Yes | Soft delete |
| POST | `/connections/{id}/interactions` | Yes | Log interaction |
| GET | `/connections/{id}/interactions` | Yes | Interaction history |
| GET | `/reminders/upcoming` | Yes | Due follow-ups |
| POST | `/connections/enrich` | Yes | LinkedIn URL → profile fields |

### Happy path example

```bash
# Register & login
curl -X POST http://localhost:8000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"securepass123"}'

TOKEN=$(curl -s -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"securepass123"}' | jq -r .access_token)

# Enrich from LinkedIn (partial without external API)
curl -X POST http://localhost:8000/connections/enrich \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"linkedin_url":"https://www.linkedin.com/in/jane-doe"}'

# Create connection & mark connected
curl -X POST http://localhost:8000/connections \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"first_name":"Jane","last_name":"Doe","status":"connected","job_title":"PM"}'

# Log an interaction
# (use connection id from previous response)
```

## LinkedIn enrichment

Without a third-party API, `/connections/enrich` normalizes the URL and infers a name from the profile slug. For full job title, company, and email data, configure a provider (e.g. Proxycurl) via:

- `LINKEDIN_ENRICHMENT_API_URL` — POST endpoint expecting `{"linkedin_url": "..."}` and returning profile JSON
- `LINKEDIN_ENRICHMENT_API_KEY` — optional Bearer token

## Migrations

```bash
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## Test

```bash
pytest
```

Tests use SQLite; CI runs against PostgreSQL.

## Next steps (not in MVP)

- Email/push notification worker for `/reminders/upcoming`
- Celery/Redis background jobs
- Relationship health scoring
- AI note summarization
