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

echo "Running migrations..."
alembic upgrade head

echo "Starting application..."
exec "$@"
