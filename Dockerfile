FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends libpq5 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt


FROM base AS production

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
COPY docker/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh

EXPOSE 8000

# The api sits behind proxies (Traefik/ALB, then nginx), so the TCP peer is
# never the real user. Uvicorn reads X-Forwarded-For, but only trusts hops
# from private networks: it walks the header right to left and stops at the
# first public address, so a client can't fake its IP by sending the header.
# The per-IP login rate limit depends on this.
ENV FORWARDED_ALLOW_IPS="127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"

ENTRYPOINT ["./entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]


FROM base AS test

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
COPY tests ./tests
COPY scripts ./scripts
COPY pytest.ini .
