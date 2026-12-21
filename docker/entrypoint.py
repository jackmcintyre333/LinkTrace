"""Container entrypoint for the api image: wait for the database, migrate, then
exec the command (CMD or the k8s args). Python rather than sh because the
production image is distroless and has no shell.

On Kubernetes a dedicated Job (k8s/base/migrate-job.yaml) owns migrations and
the api runs with RUN_MIGRATIONS=false, so several replicas never race.
docker compose keeps the default and migrates on start.
"""

import os
import subprocess
import sys
import time

import psycopg


def database_ready() -> bool:
    url = os.environ.get("DATABASE_URL", "").replace("postgresql+psycopg://", "postgresql://")
    if not url:
        return False
    try:
        psycopg.connect(url).close()
    except Exception:
        return False
    return True


def main() -> None:
    print("Waiting for database...", flush=True)
    while not database_ready():
        time.sleep(1)

    if os.environ.get("RUN_MIGRATIONS", "true") == "true":
        print("Running migrations...", flush=True)
        result = subprocess.run(["alembic", "upgrade", "head"])
        if result.returncode != 0:
            sys.exit(result.returncode)

    print("Starting application...", flush=True)
    if len(sys.argv) > 1:
        os.execvp(sys.argv[1], sys.argv[1:])


if __name__ == "__main__":
    main()
