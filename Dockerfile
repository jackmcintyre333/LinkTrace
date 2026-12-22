# Runtime: gcr.io/distroless/python3-debian13, Debian's Python 3.13 with no
# shell or package manager, running as nonroot (65532). Picked over
# python3-debian12 (Python 3.11), Chainguard's python (free tier only offers
# :latest) and copying a python.org build onto distroless/cc (hand-maintained).
# The venv is built with Debian 13's own python3, so the interpreter path and
# ABI match the runtime exactly. Keep CI's setup-python and ruff.toml on the
# same Python minor; bump all of them together.
# No libpq5: psycopg[binary] bundles its own libpq.

FROM debian:13-slim AS build

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PATH=/app/.venv/bin:$PATH

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /app/.venv

COPY requirements.txt /tmp/requirements.txt
# pip goes too: it is a package manager and nothing needs it at runtime.
RUN pip install -r /tmp/requirements.txt \
    && pip uninstall -y pip


FROM gcr.io/distroless/python3-debian13:nonroot@sha256:ea9e345788506e3b546f48ac256f461ab4c98bd08360878ae27fb1ec500304f0 AS production

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/app/.venv/bin:/usr/local/bin:/usr/bin:/bin

WORKDIR /app

COPY --from=build /app/.venv /app/.venv
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
COPY docker/entrypoint.py ./entrypoint.py

EXPOSE 8000

# The api sits behind proxies (cloudflared, then the nginx frontend), so the
# TCP peer is never the real user. Uvicorn reads X-Forwarded-For, but only
# trusts hops from the addresses below: it walks the header right to left
# and stops at the first untrusted address, so a client can't fake its IP by
# sending the header. The per-IP rate limits depend on this.
# Only the k3s pod network (10.42.0.0/16, the k3s default) is trusted, not
# every private range: a client on some other private network that reached
# the api directly could otherwise pick its own IP. Override per deployment
# (docker-compose sets its bridge network).
ENV FORWARDED_ALLOW_IPS="127.0.0.1,10.42.0.0/16"

ENTRYPOINT ["python", "/app/entrypoint.py"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]


# Not distroless: runs pytest and the smoke test, on the same interpreter and
# venv as production.
FROM build AS test

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
COPY tests ./tests
COPY scripts ./scripts
COPY pytest.ini .
