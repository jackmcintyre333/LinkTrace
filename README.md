# LinkTrace

Basic FastAPI application wired to a PostgreSQL database.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgresql+psycopg://postgres@localhost:5432/linktrace
uvicorn app.main:app --reload
```

## Test

```bash
pytest
```
