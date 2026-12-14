#!/bin/sh
set -e

echo "Waiting for database..."
until python -c "
import os, sys
import psycopg
url = os.environ.get('DATABASE_URL', '').replace('postgresql+psycopg://', 'postgresql://')
if not url:
    sys.exit(1)
psycopg.connect(url).close()
" 2>/dev/null; do
  sleep 1
done

# On Kubernetes a dedicated Job (k8s/base/migrate-job.yaml) owns migrations and
# the api runs with RUN_MIGRATIONS=false, so several replicas never race.
# docker compose keeps the default and migrates on start.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Running migrations..."
  alembic upgrade head
fi

echo "Starting application..."
exec "$@"
