"""Measure what Redis does for the API: enrichment cache and login overhead.

Starts a stub enrichment API that waits --delay-ms before answering (standing
in for a real provider), then calls /connections/enrich and /auth/login
in-process against a throwaway SQLite database, with and without Redis.

Usage (needs a Redis you don't mind clearing linktrace:* keys from):
    docker run --rm -d --name bench-redis -p 6380:6379 redis:7
    py scripts/bench_redis.py --redis-url redis://localhost:6380/0
    docker stop bench-redis
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from app.api import rate_limit
from app.config import settings
from app.db.redis_client import redis_from_url
from app.main import create_app


def start_stub_api(delay_s: float) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            time.sleep(delay_s)
            payload = json.dumps(
                {"first_name": "Bench", "last_name": "Mark", "company": "Acme", "job_title": "Engineer"}
            ).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def timed(fn) -> float:
    start = time.perf_counter()
    response = fn()
    elapsed = (time.perf_counter() - start) * 1000
    response.raise_for_status()
    return elapsed


def summary(label: str, samples: list[float]) -> str:
    p50 = statistics.median(samples)
    p95 = statistics.quantiles(samples, n=20)[18] if len(samples) >= 2 else samples[0]
    return f"| {label} | {len(samples)} | {p50:.1f} | {p95:.1f} |"


def run(redis_url: str | None, n: int, db_dir: str) -> dict[str, list[float]]:
    redis_client = redis_from_url(redis_url) if redis_url else None
    if redis_client is not None:
        # Everything under linktrace:* is disposable by design, so a clean
        # start is just deleting it. (Same reason a Redis restart is safe.)
        async def clear():
            keys = [k async for k in redis_client.scan_iter("linktrace:*")]
            if keys:
                await redis_client.delete(*keys)

        asyncio.run(clear())
        redis_client = redis_from_url(redis_url)  # fresh client for the app's event loop

    db = Path(db_dir) / f"bench-{'redis' if redis_url else 'none'}.db"
    app = create_app(f"sqlite:///{db}", redis_client=redis_client)
    results: dict[str, list[float]] = {}
    with TestClient(app) as client:
        creds = {"email": "bench@example.com", "password": "Bench-pass123"}
        client.post("/auth/register", json=creds).raise_for_status()
        results["login"] = [timed(lambda: client.post("/auth/login", json=creds)) for _ in range(n)]
        headers = {"Authorization": f"Bearer {client.post('/auth/login', json=creds).json()['access_token']}"}

        urls = [f"https://www.linkedin.com/in/bench-person-{i}" for i in range(n)]

        def enrich(url):
            return lambda: client.post("/connections/enrich", headers=headers, json={"linkedin_url": url})

        results["enrich_first"] = [timed(enrich(u)) for u in urls]
        results["enrich_repeat"] = [timed(enrich(u)) for u in urls]
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark LinkTrace with and without Redis")
    parser.add_argument("--redis-url", required=True)
    parser.add_argument("-n", type=int, default=20, help="requests per measurement")
    parser.add_argument("--delay-ms", type=int, default=500, help="stub enrichment API latency")
    args = parser.parse_args()

    # The "no Redis" run must really have none, whatever .env says.
    settings.redis_url = None
    stub = start_stub_api(args.delay_ms / 1000)
    settings.linkedin_enrichment_api_url = f"http://127.0.0.1:{stub.server_port}/enrich"
    # Lift the limits so the benchmark measures speed, not rejections.
    rate_limit.LOGIN_PER_EMAIL = rate_limit.Limit("login-email", 10**6, 900)
    rate_limit.LOGIN_PER_IP = rate_limit.Limit("login-ip", 10**6, 60)
    rate_limit.ENRICH_PER_USER = rate_limit.Limit("enrich-user", 10**6, 3600)

    # ignore_cleanup_errors: Windows keeps the SQLite files locked a moment longer.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as db_dir:
        without = run(None, args.n, db_dir)
        with_redis = run(args.redis_url, args.n, db_dir)
    stub.shutdown()

    print(f"Stub enrichment API latency: {args.delay_ms} ms\n")
    print("| Scenario | Requests | p50 ms | p95 ms |")
    print("|---|---|---|---|")
    print(summary("Enrich, no Redis (first lookup)", without["enrich_first"]))
    print(summary("Enrich, no Redis (repeat lookup)", without["enrich_repeat"]))
    print(summary("Enrich, Redis cold cache (miss)", with_redis["enrich_first"]))
    print(summary("Enrich, Redis warm cache (hit)", with_redis["enrich_repeat"]))
    print(summary("Login, no Redis", without["login"]))
    print(summary("Login, Redis rate limit", with_redis["login"]))


if __name__ == "__main__":
    main()
