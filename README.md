# LinkTrace

Backend-first personal networking CRM. Track connections, interaction history, follow-up reminders, and optional LinkedIn profile enrichment.

## Application Diagram

![img](LinkTrace%20Application%20Diagram.drawio.png)

## Release Train Diagram


═══════════════════════════════════════════════════════════════════════════════════
                        LINKTRACE RELEASE FLOW: REPO → PROD
═══════════════════════════════════════════════════════════════════════════════════

 ┌──────────────────────────── 1. LinkTrace repo (app) ───────────────────────────┐
 │                                                                                 │
 │  PR / merge to main                                                             │
 │        │                                                                        │
 │        ▼                                                                        │
 │  ┌──────────┐   ┌───────────────────────┐   ┌────────────────────────────┐      │
 │  │   lint   │──►│ build + test in k3d   │──►│ push images amd64 + arm64  │──────┼──┐
 │  │ ruff, ts │   │ unit + smoke through  │   │ (multi-arch manifest)      │      │  │
 │  │ hadolint │   │ ingress               │   └─────────────┬──────────────┘      │  │
 │  └──────────┘   └───────────────────────┘                 │                     │  │
 │                                       ┌───────────────────┴───────────┐         │  │
 │                      (ENABLE_PREVIEW) ▼                               ▼ (main,  │  │
 │                         ┌──────────────────────────┐   feat/fix commits only)   │  │
 │                         │ preview env: k3d + public│   ┌────────────────────┐   │  │
 │                         │ tunnel, link posted on PR│   │ release: tag       │   │  │
 │                         └──────────────────────────┘   │ vX.Y.Z + GH release│   │  │
 │                                                        └─────────┬──────────┘   │  │
 │                                                                  ▼              │  │
 │                                                        ┌────────────────────┐   │  │
 │                                                        │ promote: pin       │   │  │
 │                                                        │ k8s/base?ref=vX.Y.Z│   │  │
 │                                                        │ + image digests    │   │  │
 │                                                        └─────────┬──────────┘   │  │
 └──────────────────────────────────────────────────────────────────┼──────────────┘  │
                                                    opens PR        │                 │
 ┌──────────────────────── 2. linktrace-gitops repo ────────────────┼──────────────┐  │
 │                                                                  ▼              │  │
 │   ┌──────────────────────┐    ┌──────────────────────────────────────────┐      │  │
 │   │ release PR           │───►│ CI: lint ► validate manifests ►          │      │  │
 │   │ "deploy linktrace    │    │     check images exist (linux/arm64)     │      │  │
 │   │  vX.Y.Z"             │    └────────────────────┬─────────────────────┘      │  │
 │   └──────────────────────┘                         ▼                            │  │
 │                                   ╔═════════════════════════════════╗           │  │
 │                                   ║  YOU MERGE  =  DEPLOY           ║           │  │
 │                                   ║  (revert the merge = rollback)  ║           │  │
 │                                   ╚════════════════╤════════════════╝           │  │
 └────────────────────────────────────────────────────┼────────────────────────────┘  │
                                                      │ main branch                   │
                                                      │ (watched by Argo CD)          │
 ┌──────────────────────── 3. linktrace-infra repo ───┼────────────────────────────┐  │
 │                                                    │                            │  │
 │  PR ──► lint, tf fmt/validate/tflint/checkov       │                            │  │
 │         ──► terraform plan (read-only OIDC role)   │                            │  │
 │         ──► plan posted as PR comment              │                            │  │
 │                                                    │                            │  │
 │  merge to main ──► plan saved to S3                │                            │  │
 │                ──► deploy (prod env, apply OIDC role)                           │  │
 │                    terraform apply <saved plan> ───┼──────────────┐             │  │
 │                ──► release: tag vX.Y.Z             │              │             │  │
 │                    write tag ► SSM /linktrace/prod/ansible_ref    │             │  │
 └────────────────────────────────────┬───────────────┼──────────────┼─────────────┘  │
                                      │               │              │                │
                                      │ reads ref     │              │ creates/       │
                                      ▼               │              ▼ updates        │
 ┌──────────────────────────── AWS us-east-2 ─────────┼──────────────────────────────┐ │
 │   VPC · EC2 Auto Scaling Group · EBS · S3 · SSM · CloudWatch · SNS · Budgets       │ │
 │                                                    │                               │ │
 │   ┌──────────────────────── EC2 node (k3s) ────────┼────────────────────────────┐  │ │
 │   │                                                ▼                            │  │ │
 │   │  ┌──────────────────────────┐ installs ┌──────────────┐                     │  │ │
 │   │  │ ansible-pull timer       │─────────►│   Argo CD    │ auto-sync           │  │ │
 │   │  │ every 30 min, pulls      │ & config │ (pulls gitops│ prune + selfHeal    │  │ │
 │   │  │ infra repo @ ansible_ref │          │  main)       │                     │  │ │
 │   │  │ roles: baseline, k3s,    │          └──────┬───────┘                     │  │ │
 │   │  │ cloudwatch, argocd       │                 │ sync waves                  │  │ │
 │   │  └──────────────────────────┘                 ▼                             │  │ │
 │   │                       ┌──────────────────────────────────────────┐          │  │ │
 │   │                       │ wave -2: secrets (SSM) · Postgres · Redis│          │  │ │
 │   │                       │ wave -1: migrate Job (alembic upgrade)   │          │  │ │
 │   │                       │ wave  0: api · frontend · reminder-worker│◄─────────┼──┼─┘
 │   │                       └──────────────────────────────────────────┘  pulls   │  │
 │   │                                                         images by digest    │  │
 │   └─────────────────────────────────────────────────────────────────────────────┘  │
 └────────────────────────────────────────────────────────────────────────────────────┘
          ▲
          │ GHCR (ghcr.io/…/linktrace-api, linktrace-frontend) ── image source

 KEY POINTS
  • Prod app changes only when the gitops release PR is merged; images pinned by digest.
  • Nothing pushes into the cluster: Argo CD and ansible-pull both PULL from GitHub.
  • AWS access from CI is keyless (GitHub OIDC): read-only role for plan, apply role for deploy.

## Stack

- **FastAPI** — REST API with OpenAPI docs at `/docs`
- **PostgreSQL** — primary database
- **SQLAlchemy 2** — ORM
- **Alembic** — migrations
- **JWT** — authentication
- **Redis** (optional) — rate limiting and enrichment cache; see [Redis](#redis)

## Data model

| Table | Purpose |
|-------|---------|
| `users` | Account + auth |
| `connections` | People in your network (soft-deleted, not destroyed) |
| `interactions` | Timeline of conversations and status changes. Logged interactions can be edited or deleted; status changes are recorded automatically |
| `reminder_notifications` | One row per follow-up reminder email (the worker's ledger) |
| `stripe_events` | Stripe webhook event ids already handled; see [Billing](#billing-subscriptions) |

### Status history

Every status change is recorded in `interactions`, so you can always answer
"when did I connect with this person, and how?"

| What happened | What gets written |
|---------------|-------------------|
| Connection created | A `status_change` row, `status_from` NULL → initial status ("added to network") |
| Status edited via `PUT /connections/{id}` | A `status_change` row, old → new status |
| Interaction logged that connects someone | The interaction row itself carries `status_from` → `connected` |
| Edit that leaves status unchanged | Nothing |
| Connection imported from a spreadsheet | A `status_change` row like a manual create, but dated from the sheet's date (or the import's default date) instead of now. See [Spreadsheet import](#spreadsheet-import). |

Each row also stores the `followup_reminder_date` it scheduled. Clients cannot
submit `status_change` entries themselves (422).

```sql
-- When did I connect with each person, and through what?
SELECT c.first_name, i.interaction_date, i.interaction_type
FROM interactions i JOIN connections c ON c.id = i.connection_id
WHERE i.status_to = 'connected';
```

Connections that existed before migration `003` have no status history; it
was never captured, and backfilling would invent dates.

### Guarantees enforced by the database

The schema does not rely on application code to stay consistent:

| Constraint | What it prevents |
|------------|------------------|
| `fk_interactions_connection_user` | Logging an interaction against another user's connection. `(connection_id, user_id)` must match a real `(id, user_id)` pair. |
| `ck_connections_status` | A typo'd status such as `conncted` being stored. |
| `ck_connections_identifiable` | A connection row with no name, email, or LinkedIn URL. |
| `uq_connections_user_linkedin` | Two live connections sharing one LinkedIn profile (case- and whitespace-insensitive, ignores soft-deleted rows). |
| `ck_interactions_type` / `ck_interactions_direction` | Unknown interaction types or directions. |
| `ON DELETE CASCADE` | Orphaned connections or interactions after a user is deleted. |
| `interactions_append_only` trigger | Editing history after the fact. `UPDATE` on `interactions` is rejected; log a new entry instead. Deletes still work, so cascades are unaffected. |
| `ck_interactions_status_*` | A status move with no destination, a typo'd status, or a "move" from a status to itself. |

Violations surface as **409 Conflict** from the API, not 500.

Two partial indexes back the hot reads: `ix_connections_followup_due`
(which follow-ups are due) and `ix_interactions_timeline` (one connection's
history, newest first).

When a connection’s status becomes **connected**, `next_followup_at` is set automatically to 6 calendar months after the connected date (configurable via `FOLLOWUP_MONTHS`; a date already past is due now). Only connected people can have a follow-up. Logging an interaction sets `last_contacted_at` to the latest interaction date and reschedules the follow-up, unless the interaction is from an earlier day (in the user's time zone) than the last contact, which leaves the follow-up alone.

## Run locally

```powershell
cd LinkTrace
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

copy .env.example .env        # then set SECRET_KEY

docker compose up -d db       # Postgres 16, published on host port 5433
py -m alembic upgrade head    # build the schema (required — see note below)
py -m uvicorn app.main:app --reload
```

API docs: http://127.0.0.1:8000/docs

### Why host port 5433

A native PostgreSQL install (the Windows `postgresql-x64-*` service) usually
owns port 5432 already. When it does, `localhost:5432` reaches *that* server,
not the container, and you get `password authentication failed for user
"postgres"` even though the container is healthy. The container therefore
publishes on **5433** by default. Override with `POSTGRES_HOST_PORT` in `.env`.

Inside the Docker network nothing changes: the API still reaches Postgres at
`db:5432`, so CI and `docker compose up` are unaffected.

To check what holds a port:

```powershell
Get-NetTCPConnection -LocalPort 5432 -State Listen |
  ForEach-Object { Get-Process -Id $_.OwningProcess }
```

### Migrations are required on Postgres

The app no longer calls `create_all()` against Postgres. Building tables from
ORM metadata would create them behind Alembic's back, leaving `alembic_version`
empty so the next `alembic upgrade head` fails on already-existing relations.
Run migrations explicitly:

```powershell
py -m alembic upgrade head
```

SQLite still auto-creates, which is what keeps the test suite fast. Set
`DB_AUTO_CREATE=1` to force auto-create anywhere (not recommended).

## Look at the database

Three ways, in increasing order of detail.

**1. Adminer — browse and query in the browser**

```powershell
docker compose --profile tools up -d adminer
```

Open http://localhost:8080 and log in with:

| Field | Value |
|-------|-------|
| System | PostgreSQL |
| Server | `db` |
| Username | `postgres` |
| Password | `postgres` |
| Database | `linktrace` |

**2. psql — inspect the real schema, constraints and indexes**

```powershell
docker compose exec db psql -U postgres -d linktrace -c "\d connections"
docker compose exec db psql -U postgres -d linktrace -c "\d interactions"
```

**3. Seed demo data so there is something to look at**

```powershell
py scripts/seed_demo.py --reset
```

Creates `demo@linktrace.dev` / `demopass123` with eight connections across
every status and nine interactions, two of them already overdue for follow-up.

## Run with Docker (full stack)

Requires **Docker Desktop** running.

```powershell
# Build and start Postgres, API, and frontend
docker compose up --build

# Frontend: http://localhost:5173
# API docs: http://localhost:8000/docs
```

The frontend image is built from `frontend/Dockerfile` (Vite production build + nginx). Nginx serves the app and proxies `/api` to the API container, so no extra CORS setup is needed in the browser.

Services:
| Service | Purpose |
|---------|---------|
| `db` | Postgres 16 |
| `redis` | Redis 7 for rate limits and the enrichment cache; in memory only, no host port (see [Redis](#redis)) |
| `api` | FastAPI app (runs migrations on startup) |
| `frontend` | React app (nginx on port 5173 → container port 8080) |
| `reminder-worker` | Sends follow-up reminder emails every 15 minutes (see [Reminder emails](#reminder-emails)) |
| `adminer` | Database browser on port 8080 (profile `tools`) |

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

### Debugging the distroless images

The production images have no shell, package manager or curl/wget, and run as
non-root (uid 65532). The api image is `gcr.io/distroless/python3-debian13`
with the app's venv on top; the frontend is `cgr.dev/chainguard/nginx`, which
listens on **8080** (not 80). `docker compose exec api sh` and
`kubectl exec ... -- sh` therefore fail. Instead:

```sh
# Python and nginx are there, so many checks need no shell
docker compose exec api python -c "import app.main"
docker compose exec frontend nginx -T              # dump the nginx config

# Kubernetes: attach a throwaway busybox that shares the api's process namespace
# (debug needs a pod name, not deploy/api)
pod=$(kubectl -n linktrace get pod -l app.kubernetes.io/name=api -o name | head -1)
kubectl -n linktrace debug -it "$pod" --image=busybox:1.37 --target=api --profile=general -- sh
#   the app's files are then under /proc/1/root/app

# The same bases with a busybox shell (:debug variants)
docker run --rm -it --entrypoint sh gcr.io/distroless/python3-debian13:debug-nonroot
docker run --rm -it --entrypoint sh cgr.dev/chainguard/nginx:latest-dev
```

For a one-off command in the api image, override the entrypoint with `python`
(`docker run --rm --entrypoint python linktrace-api:dev -c "..."`), as the
reminder worker does. pip is not in the image.

## Run on Kubernetes (local k3s via k3d)

The `k8s/base` manifests are what production runs: Argo CD deploys them, pinned
to a release tag, from the `linktrace-gitops` repo onto k3s on AWS (see
[docs/deployment.md](docs/deployment.md)). Locally they run on
[k3d](https://k3d.io), which is k3s inside Docker.

Requires **Docker Desktop**, `kubectl` (ships with Docker Desktop) and `k3d`
(`choco install k3d`, or download `k3d-windows-amd64.exe` from the k3d
releases page onto your PATH as `k3d.exe`). Run from Git Bash:

```sh
bash scripts/k8s_local.sh up       # create cluster, build images, deploy
bash scripts/k8s_local.sh deploy   # after code changes: rebuild + roll pods
bash scripts/k8s_local.sh test     # pytest + smoke test as pods (what CI runs)
bash scripts/k8s_local.sh down     # delete cluster (and its database)

# App:      http://localhost:8080
# API docs: http://localhost:8080/api/docs
python scripts/smoke_test.py --base-url http://localhost:8080/api --email you+$RANDOM@example.com
```

Port 8080 is also Adminer's default in Compose; set `ADMINER_PORT` if you run both.

Layout (Kustomize, which Argo CD reads natively):

| Path | Purpose |
|------|---------|
| `k8s/base/` | api + frontend Deployments/Services, an Ingress, the api HPA (1–3 replicas at 70% CPU), the reminder CronJob and the `migrate` Job. Environment-agnostic. |
| `k8s/overlays/local/` | k3d: `linktrace` namespace, in-cluster Postgres and Redis, locally built `:dev` images, dev secrets. |
| `k8s/k3d-cluster.yaml` | Cluster definition (maps host 8080 to the Traefik ingress). |

The ingress sends everything to the frontend, and nginx proxies `/api/` to the
`api` Service exactly as in Compose, so the ingress needs no path rewriting.

Migrations run in the `migrate` Job, not in the api pods (which set
`RUN_MIGRATIONS=false`), so the HPA can run several api replicas safely. Under
Argo CD the Job is a sync hook that must succeed before the api rolls out;
`k8s_local.sh` recreates it on every deploy and waits for it.

Useful commands:

```sh
kubectl --context k3d-linktrace -n linktrace get pods
kubectl --context k3d-linktrace -n linktrace logs deploy/api -f
kubectl --context k3d-linktrace -n linktrace port-forward svc/postgres 5434:5432   # psql / DBeaver
kubectl kustomize k8s/overlays/local   # render what would be applied
```

## CI (GitHub Actions)

`.github/workflows/ci.yml` runs on pull requests, pushes to `main`, and manually
(**Actions → CI → Run workflow**, which also lets you pick the preview length).

```
lint ─► docker-build-and-test ─► build-arm64 ─► manifest ─┬─► release ─► promote (main, needs approval)
                                                          └─► preview (only if ENABLE_PREVIEW is true)
```

### 0. Lint (`lint`)

Runs first; nothing is built unless it passes. Conventional Commit subjects
(and the PR title) via `.github/scripts/check-commits.sh`, `ruff check` +
`ruff format --check` (settings in `ruff.toml`), frontend `tsc --noEmit`,
hadolint on both Dockerfiles (`.hadolint.yaml`), actionlint + shellcheck on the
workflows, and every `k8s/overlays/*` rendered with kustomize and validated by
kubeconform.

### 1. Build and test (`docker-build-and-test`)

1. Builds the API, frontend (includes the `npm run build` production build) and test images,
   and scans the API and frontend images with Trivy (results in **Security → Code scanning**)
2. Creates a k3d cluster and deploys `k8s/overlays/local`, the same manifests
   used locally (`SKIP_BUILD=1 bash scripts/k8s_local.sh up`)
3. Checks the ingress serves the frontend and proxies `/api/health`
4. Runs `pytest` and `scripts/smoke_test.py` as pods in the cluster
   (`bash scripts/k8s_local.sh test`); on failure, dumps pod status and logs
5. Runs a ZAP baseline scan against the ingress (report in the job summary)
   and, on pull requests, fails on fixable high/critical image vulnerabilities
6. **Only if everything passed**, pushes the images to GitHub Container Registry:
   - `ghcr.io/<owner>/linktrace-api`
   - `ghcr.io/<owner>/linktrace-frontend`

   Every image gets a version tag (see [Semantic versioning](#3-semantic-versioning-release)):

   | Build                          | Version tag                | Also tagged          |
   |--------------------------------|----------------------------|----------------------|
   | main, with a release           | `1.5.0`                    | `main`, `sha-…`      |
   | main, no bump                  | `1.4.2-main.<sha>`         | `main`, `sha-…`      |
   | pull request                   | `1.5.0-pr.<number>`        | `pr-<number>`, `sha-…` |
   | manual run on another branch   | `1.5.0-<branch>.<sha>`     | `sha-…`              |

   For PRs, the version is the one that merging would release. Images also carry
   the version in their `org.opencontainers.image.version` label. Fork and
   Dependabot PRs are built and tested but not pushed.

CI builds each image with both its registry name and the `linktrace-*:dev`
name the local overlay deploys, so the image that was tested is the one pushed.

**Multi-arch.** Production runs on an arm64 (Graviton) node. This job pushes
`…:sha-<sha>-amd64`; `build-arm64` builds the same source natively on GitHub's
arm64 runner, smoke-checks it and pushes `…-arm64`; `manifest` joins them so
every tag in the table above is a multi-arch image.

### 2. Preview link (`preview`)

**Off by default.** The job runs only when the `ENABLE_PREVIEW` repository (or
organization) variable is `true`: **Settings → Secrets and variables → Actions →
Variables**, or `gh variable set ENABLE_PREVIEW --body true`. Fork and Dependabot
PRs never get a preview.

The preview job pulls the images it just pushed, deploys them to a k3d cluster
on the runner (with a random `SECRET_KEY` in place of the dev one), seeds the
demo user, and exposes the frontend at a public
`https://<random>.trycloudflare.com` URL (Cloudflare quick tunnel, no account
needed). Before publishing the link, it runs the smoke test through that URL.

- **PRs:** the link is posted as a PR comment that updates on each push. When the
  preview shuts down, the comment changes to say so.
- **main / manual runs:** the link is in the run's summary page.
- Log in with `demo@linktrace.dev` / `demopass123`.
- The preview stays up for 60 minutes by default. Change the default with the
  `PREVIEW_MINUTES` repository variable (max 340). To get a fresh link, re-run
  the `preview` job.
- Anyone with the link can use the app, so the API runs with a random
  `SECRET_KEY` and a throwaway database.

Run integration tests against a preview from your machine:

```bash
python scripts/smoke_test.py --base-url https://<random>.trycloudflare.com/api --email me+1@example.com
```

### 3. Semantic versioning (`release`)

On every push to `main` that passes tests, `scripts/next_version.sh` reads the
commits since the latest `vX.Y.Z` tag:

| Commit message                                                    | Bump  | Example         |
|-------------------------------------------------------------------|-------|-----------------|
| `BREAKING CHANGE` at the start of any line, or `type!:` subject   | major | `1.4.2 → 2.0.0` |
| `feat:` / `feat(scope):`                                          | minor | `1.4.2 → 1.5.0` |
| `fix:` / `fix(scope):`                                            | patch | `1.4.2 → 1.4.3` |
| anything else (`chore:`, `docs:`, merge commits, …)               | none  |                 |

On a bump, CI creates the git tag and a GitHub Release with generated notes. It
then tags the already-tested images `X.Y.Z`, `X.Y`, `X` and `latest`; nothing is
rebuilt. Each PR's build summary and preview comment show what version merging
would release. To check locally: `bash scripts/next_version.sh`.

> If you squash-merge PRs, the **PR title** becomes the commit message, so give
> it the `feat:` / `fix:` prefix. The lint job checks it.

### 4. Promote to production (`promote`)

After a release, `promote` pauses for approval in the `prod` environment, then
opens a PR in `linktrace-gitops` that pins prod to the new version: `k8s/base`
at `?ref=vX.Y.Z` and both images by digest. **Merging that PR is the deploy**;
Argo CD syncs it. Reverting it rolls back. It needs the `GITOPS_PR_TOKEN`
secret (a fine-grained token with Contents and Pull requests write on
`linktrace-gitops` only). Details: [docs/deployment.md](docs/deployment.md).

### Security scanning (`security.yml`)

A separate workflow runs CodeQL, dependency review and a Trivy scan of the repo
on pull requests and `main`, and nightly also scans the images production runs
and runs a full ZAP scan against a throwaway cluster. What runs where, what
blocks a merge, and how to triage findings: [SECURITY.md](SECURITY.md).

Product analytics come from JSON events the app logs; see
[docs/analytics-events.md](docs/analytics-events.md).


## Web frontend

React + Vite app in `frontend/` that talks to the FastAPI API.

### Run locally (recommended)

Terminal 1 — API:

```powershell
cd LinkTrace
.venv\Scripts\activate
py -m uvicorn app.main:app --reload
```

Terminal 2 — frontend:

```powershell
cd LinkTrace\frontend
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/api` to the API on port 8000.

For the full stack in Docker (production build + nginx), use `docker compose up --build` instead — see **Run with Docker** above.

### Frontend features

| Feature | UI location |
|---------|-------------|
| Register / login | `/register`, `/login` |
| Dashboard with stats & due reminders | `/` |
| List & search connections | `/connections` |
| Add connection + LinkedIn auto-fill | `/connections/new` |
| Import connections from a .csv / .xlsx sheet | `/connections/import` (**Import** button on Connections) |
| Fill in missing info, one connection at a time | `/connections/review` (dashboard card, **Needs info** filter, after an import) |
| Edit profile, status, notes | `/connections/{id}` |
| Log outreach & schedule follow-up | Connection detail sidebar |
| Reminder email opt-in / opt-out | `/settings`; email links land on `/notifications/confirm` and `/notifications/unsubscribe` |
| 6-month reminder scheduling | Automatic when status → connected or interaction logged |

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
| GET | `/notifications/settings` | Yes | Reminder email opt-in state |
| POST | `/notifications/email/subscribe` | Yes | Opt in; emails a confirmation link |
| POST | `/notifications/email/confirm` | Token | Confirm opt-in (`{"token": ...}` from the email) |
| POST | `/notifications/email/unsubscribe` | Yes | Opt out |
| POST | `/notifications/email/unsubscribe-link` | Token | Opt out from the link in a reminder email |
| POST | `/connections/enrich` | Yes | LinkedIn URL → profile fields |
| POST | `/connections/import/preview` | Yes | Upload a .csv / .xlsx (multipart `file`); returns guessed column mapping + cleaned rows |
| POST | `/connections/import/remap` | Yes | Re-read the same sheet with a different column mapping |
| POST | `/connections/import` | Yes | Create the reviewed rows; returns per-row created / duplicate / failed |
| GET | `/connections/export.csv` | Yes | Download everything as a CSV the importer reads back |
| GET | `/billing/config` | No | Billing on/off, trial length, whether the founding price is still offered (never the count) |
| POST | `/billing/checkout` | Yes | Stripe Checkout URL for the 14-day trial |
| POST | `/billing/portal` | Yes | Stripe billing portal URL (cancel, change card) |
| POST | `/billing/webhook` | Stripe signature | Subscription changes from Stripe |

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

## Reminder emails

Users can get an email when a follow-up (`connections.next_followup_at`) comes
due. It is off by default and uses double opt-in:

1. **Settings → Turn on reminder emails** emails a confirmation link (valid 48h).
2. Clicking it (`/notifications/confirm?token=...`) turns reminders on.
3. Every reminder email has an unsubscribe link that works without signing in.

Only follow-ups that come due *after* the user confirmed are emailed, so
opting in with a backlog of overdue follow-ups doesn't send a flood of email.
The dashboard still lists those.

### How the worker decides what to send

There is no per-reminder timer or job. The schedule is the
`next_followup_at` column in Postgres, and `app/workers/reminders.py` makes a
pass over it:

1. **Enqueue:** for every due follow-up whose owner has confirmed, insert a
   `reminder_notifications` row. `(connection_id, followup_at)` is unique, so
   each scheduled follow-up gets at most one email.
2. **Send:** claim pending rows one at a time (`FOR UPDATE SKIP LOCKED`), send
   through [Resend](https://resend.com), and record `sent` / `failed`. A row
   is `skipped` if the follow-up was rescheduled, the connection deleted, or
   the user unsubscribed before it went out. Failures retry on later passes,
   up to `REMINDER_MAX_ATTEMPTS` (5).

Because all state is in the database, the worker can die at any point. The
next pass sends everything that came due while it was down, and nothing is
sent twice: overlapping runs skip each other's locked rows, and the Resend
`Idempotency-Key` (the row id) covers a crash between sending and recording.
Rescheduling a follow-up (logging an interaction, editing the date) creates a
fresh reminder for the new date.

| Where | How it runs |
|-------|-------------|
| Kubernetes | `k8s/base/reminder-worker.yaml`: a CronJob every 15 min running `--once`, then the pod exits. `startingDeadlineSeconds: 3600` starts a missed run when the cluster comes back. |
| Docker Compose | `reminder-worker` service: loops every `REMINDER_WORKER_INTERVAL_SECONDS`, `restart: unless-stopped`. |
| Anywhere else | `python -m app.workers.reminders --once` from cron. |

### Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `RESEND_API_KEY` | empty | Resend API key. Empty = the confirmation email is **logged, not sent** (Settings says so), and the worker queues reminders without sending them until a key is set. |
| `EMAIL_FROM` | `LinkTrace <onboarding@resend.dev>` | Sender. Must be on a domain verified in Resend; `onboarding@resend.dev` only delivers to your own Resend account address. |
| `APP_BASE_URL` | `http://localhost:5173` | Frontend URL used for links in emails. |
| `REMINDER_WORKER_INTERVAL_SECONDS` | `900` | Loop interval (compose only; the CronJob uses its schedule). |
| `REMINDER_MAX_ATTEMPTS` | `5` | Give up on an email after this many failures. |

### Try it locally

```powershell
docker compose up --build
# 1. Register at http://localhost:5173, open Settings, turn on reminder emails.
# 2. Copy the confirm link from the API logs (no RESEND_API_KEY = logged):
docker compose logs api | Select-String "notifications/confirm"
# 3. Give a connection a follow-up a minute from now, wait, then run a pass:
#    (needs RESEND_API_KEY; without one the reminder stays queued)
docker compose run --rm --entrypoint "" reminder-worker python -m app.workers.reminders --once
```

### Setting up Resend

1. Sign up at [resend.com](https://resend.com) and add your domain under
   **Domains**. Add the DNS records it shows (SPF, DKIM) at your DNS host
   (Cloudflare for linktrace.org) and wait for it to show **Verified**.
2. Under **API Keys**, create a key with **Sending access** only.
3. Set `EMAIL_FROM` to an address on that domain, e.g.
   `LinkTrace <reminders@linktrace.org>`. With the default
   `onboarding@resend.dev`, Resend rejects mail to anyone except your own
   Resend account address, and Settings shows "couldn't send the confirmation
   email".
4. Locally: put both in `.env` and restart compose. In production: store the
   key in SSM (`/linktrace/prod/app/RESEND_API_KEY`, see the linktrace-infra
   README) and set `EMAIL_FROM` in the prod overlay's `api-config` in
   linktrace-gitops.

On Kubernetes, trigger a run without waiting for the schedule:

```bash
kubectl -n linktrace create job --from=cronjob/reminder-worker reminder-manual-1
kubectl -n linktrace logs job/reminder-manual-1
```

## Billing (subscriptions)

LinkTrace is a paid app with a **14-day free trial that needs a card**. Stripe
hosts everything that touches money: Checkout, the billing portal (cancel,
change card, invoices), receipts and the "your trial ends soon" email.

| | |
|---|---|
| Plan | One plan, billed monthly |
| Founding price | $4.99/mo for the first 1,000 members, kept while the subscription stays live |
| Regular price | $7.99/mo once founding spots are gone |
| Trial | 14 days, card collected up front, one trial per account |
| After a subscription ends | Read-only: sign in, view and export, but no adding or editing |

### How it fits together

1. Sign-up creates the account, then `POST /billing/checkout` creates a Stripe
   customer and returns a Checkout URL (founding price while
   `founding_remaining > 0`, trial unless the account already had one).
2. Checkout returns to `/welcome`, which polls `/auth/me` until the webhook has
   recorded the subscription, then opens the app.
3. Stripe calls `POST /billing/webhook` for `customer.subscription.created`,
   `.updated` and `.deleted`. The handler checks the signature, stores the event
   id (retries are processed once) and **fetches the subscription again from
   Stripe**, so events that arrive out of order can't roll the status back.
4. `users` mirrors the subscription: `subscription_status` (Stripe's value),
   `trial_ends_at`, `current_period_end`, `cancel_at_period_end`,
   `is_founding_member`.
5. Writes to `/connections*` return **402 `subscription_required`** unless the
   status is `trialing`, `active` or `past_due`. Reads and
   `GET /connections/export.csv` always work.

A founding spot is held while its subscription is live. The public
`GET /billing/config` only says whether the founding price is still offered;
the number of spots left (and so the number of members) is never shown.

Code: `app/services/billing.py` (rules), `app/services/stripe_gateway.py` (the
only module that imports `stripe`), `app/api/routes/billing.py`.

### Configuration

Billing is **on only when all four** of these are set; otherwise checkout is
unavailable and nobody is blocked (local dev, tests, CI previews and the load
test replica run this way).

| Variable | What |
|---|---|
| `STRIPE_SECRET_KEY` | Secret key (`sk_test_…` / `sk_live_…`) |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the webhook endpoint (`whsec_…`) |
| `STRIPE_PRICE_FOUNDING` | Price id of the $4.99/mo founding price |
| `STRIPE_PRICE_STANDARD` | Price id of the $7.99/mo regular price |
| `STRIPE_AUTOMATIC_TAX` | `true` to add sales tax with Stripe Tax (on in production) |

In production the two secrets come from SSM (`/linktrace/prod/app/STRIPE_*`,
see linktrace-infra) and the rest from the `api-config` ConfigMap in
linktrace-gitops.

### Try it locally (Stripe test mode)

1. Put test-mode values for the variables above in `.env` and run
   `docker compose up --build`.
2. Forward webhooks with the [Stripe CLI](https://docs.stripe.com/stripe-cli):
   `stripe listen --forward-to localhost:8000/billing/webhook`, and put the
   `whsec_…` it prints in `STRIPE_WEBHOOK_SECRET` (restart the api).
3. Sign up at http://localhost and pay with `4242 4242 4242 4242`, any future
   date and CVC. You land on Today with "Free trial: 14 days left".
4. Other cards: `4000 0000 0000 0341` attaches but fails when charged (past_due
   banner). Use a Stripe test clock to move past the trial end or a cancellation.

### Stripe Dashboard setup (once per mode)

Do this in test mode first, then again in live mode.

1. **Product** "LinkTrace" with two recurring monthly prices: Founding $4.99 and
   Standard $7.99. Copy both price ids.
2. **Settings → Business → Public details:** business name, support email
   (support.linktrace@gmail.com), and the URLs
   https://linktrace.org/terms and https://linktrace.org/privacy. Checkout
   requires the terms URL because it asks for consent to the terms.
3. **Billing → Customer portal:** allow cancelling (at the end of the period) and
   updating payment methods; turn off switching plans.
4. **Billing → Subscriptions and emails:** turn on trial-ending reminder emails,
   receipts for successful payments and emails for failed payments.
5. **Tax:** turn on Stripe Tax, set the origin address and add a registration for
   each state where you must collect sales tax.
6. **Developers → Webhooks:** endpoint `https://linktrace.org/api/billing/webhook`
   with events `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Copy its signing secret.

## Spreadsheet import

**Connections → Import** turns a networking spreadsheet into connections. The
sheet doesn't need a fixed layout: LinkTrace guesses what each column is and
cleans each value, then shows everything for review before anything is saved.

1. **Upload** a `.csv` or `.xlsx` (first sheet only, up to 5 MB and 1,000 rows).
2. **Step 1: check the columns.** Each sheet column shows an example value and
   the field it will be saved as. Change any wrong guess from its dropdown.
3. **Step 2: review the rows.** Edit any cell, untick rows you don't want, and
   set the date used for rows with no date. Rows with errors or duplicates
   start unticked.
4. **Import.** A summary lists what was created, skipped as a duplicate, or
   failed, and why.

The server keeps no state between these steps. The browser holds the parsed
sheet and sends the final rows back, and the server re-checks them before
saving. Rows are saved one at a time, so one bad row doesn't stop the rest.

### How columns are guessed

Rules only, no LLM, so the same sheet always reads the same way.

- **Header row:** the first row with at least two recognisable column names,
  so a title row above the table is skipped. Falls back to row 1.
- **Header names** are matched by keyword, in order. For example, "Date
  Connected" is a date, "LinkedIn Connected" is a status, "Contact Linkedin" is
  a LinkedIn URL, and "Contact email" is an email, not a name.
- **Unrecognised headers** are guessed from their values (mostly LinkedIn
  links, emails, or phone numbers). Anything still unknown goes into notes as
  `Header: value`, so no data is silently dropped.

### How values are cleaned

| Field | Rule |
|-------|------|
| Name | Split into first / last on the first space. Credentials after a comma are dropped (`Nick Smith, SHRM-CP`), and `Smith, Nick` is read last-name-first. Relationship names (`Uncle Paul`, `Sam's Dad`, `Kelly - Family`) are kept whole and flagged. |
| Email / phone | Sorted by what the value looks like, so a phone number in the email column is saved as the phone. Invalid emails are errors. |
| LinkedIn URL | Normalised to `https://www.linkedin.com/in/<slug>`, with tracking query strings removed. Internal `ACoA…` profile-ID URLs are kept but flagged. |
| Status | `Connected` → connected, `Reached Out To` / `Pending` → pending, `Not Connected` → not connected. `Family` → connected, with "How you met" set to `Family`. Blank → `unknown`; anything else → `unknown`, flagged. |
| Date connected | Accepts `6/17/2026`, `June 18th, 2026`, `2026-06-17` and Excel dates. US month/day order. |
| Notes | The first notes-like column (e.g. "Comments") goes in as written. Other notes columns and unrecognised columns follow as `Header: value` lines. |
| How you met (`source`) | Left empty for you to fill in, except `Family` rows. |

A row needs a name, email, or LinkedIn URL, the same rule the database enforces.

### Dates and follow-ups

A sheet can't say when each row was added (CSV has no metadata, and `.xlsx`
only has dates for the whole file), so each row's date comes from:

- **The sheet's date column, or a date you type into the row.** This sets
  `connected_on` and `last_contacted_at`, dates the "added to network" history
  entry, and starts the follow-up timer for connected rows.
- **Otherwise, the import's default date** (today unless you change it). This
  dates the history entry and the follow-up, but doesn't set `connected_on`
  or `last_contacted_at`, because it's a guess. Those rows are flagged as
  missing "when you connected" (see [Missing info](#missing-info)).

`created_at` is always the real import time. An old default date can put
follow-ups in the past, and the reminder worker will email those on its next
pass if the user has reminder emails on.

### Duplicates

A row is skipped if it matches an existing connection, or an earlier row in
the same sheet, on LinkedIn URL or email. A row with neither is matched on
first name + last name + company. Matches are reported, not merged.

### Code

| Path | Purpose |
|------|---------|
| `app/services/spreadsheet_import.py` | Reading files, guessing columns, cleaning values, duplicates, saving |
| `app/api/routes/imports.py` | The three `/connections/import` endpoints |
| `frontend/src/pages/ImportConnectionsPage.tsx` | Upload, review and results UI |
| `tests/test_spreadsheet_import.py` | Tests, using the made-up `tests/fixtures/sample_connections.csv` |

The test fixture is invented on purpose. Real networking sheets contain other
people's details and personal notes, so don't commit one.

### From the command line

```bash
curl -X POST http://localhost:8000/connections/import/preview \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@connections.csv"
# Review the "rows" in the response, then send back the ones to create:
curl -X POST http://localhost:8000/connections/import \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"rows": [ ...rows from preview... ], "default_date": "2026-01-01"}'
```

## Missing info

Imported sheets (and quick manual adds) often leave out the details that make a
connection useful later. LinkTrace never blocks saving, but it flags what's
missing and makes it quick to fill in.

| Field | Flagged when | "Doesn't have one or Not Applicable"? |
|-------|--------------|---------------------------|
| Status | `unknown` (only set by import, for blank or unrecognised statuses) | No |
| When you connected (`connected_on`) | Empty and status is connected | No |
| Notes (`notes_summary`) | Empty or whitespace | No |
| LinkedIn | Empty, unless `linkedin_not_applicable` | Yes |
| Company | Empty, unless `company_not_applicable` | Yes |

Phone, email and job title are optional and never flagged. The API computes
this once, as `missing_fields` on every connection response
(`ConnectionResponse.missing_fields` in `app/schemas/connection.py`), and the
UI reads it everywhere:

- **Dashboard:** "N connections are missing info" card, plus an **Unknown**
  stat when any exist.
- **Connections list:** a **Needs info** badge naming the missing fields, and a
  **Needs info** filter (`/connections?filter=needs-info`).
- **Connection page:** missing fields shown in amber, with an inline form to
  fill them in. "Doesn't have one" can be undone from the Contact section.
- **Walkthrough (`/connections/review`):** one connection at a time, showing
  only its missing fields. **Save & next** or **Skip** (back of the line for
  this visit). Connected people first, then pending, unknown, not connected;
  most-missing first within each.
- **Import step 2:** empty cells for these fields are highlighted, with a count.

`unknown` can't be chosen when creating or editing a connection (422); it only
goes away when the user picks a real status. It's treated like not connected
for follow-ups.

Migration `005` backfilled `connected_on` from status history for connections
created in the app, and from the sheet date for imported rows that had one.
Imported rows without a date were left empty (their history date was the
guessed default), and `source = 'spreadsheet_import'` was cleared. Rows
imported with a blank status before `005` were stored as `not_connected` and
can't be told apart, so they don't become `unknown`.

## LinkedIn enrichment

Without a third-party API, `/connections/enrich` normalizes the URL and infers a name from the profile slug. For full job title, company, and email data, configure a provider (e.g. Proxycurl) via:

- `LINKEDIN_ENRICHMENT_API_URL` — POST endpoint expecting `{"linkedin_url": "..."}` and returning profile JSON
- `LINKEDIN_ENRICHMENT_API_KEY` — optional Bearer token

## Redis

Redis sits beside Postgres and does two jobs: rate limiting and caching
LinkedIn enrichment results. It is optional. Leave `REDIS_URL` unset and the
API runs exactly as before, minus those two features.

### The rule: only data that is safe to lose

Postgres is the source of truth. Redis keeps everything in memory, saves
nothing to disk (`--save "" --appendonly no`), and evicts old keys when full.
So it may only hold things that can vanish without anyone noticing:

| Key | What it is | Expires after | If it disappears |
|-----|------------|---------------|------------------|
| `linktrace:rl:login-email:<email>` | Login attempts for one account | 15 min | That window's count restarts |
| `linktrace:rl:login-ip:<ip>` | Login attempts from one client | 1 min | Same |
| `linktrace:rl:enrich-user:<user id>` | Enrich calls by one user | 1 hour | Same |
| `linktrace:enrich:v1:<profile url>` | A successful enrichment response | 7 days | The next lookup calls the API again |

A cache is not a backup. It only speeds up reads while Postgres is healthy;
it can't stand in for Postgres when Postgres is down. Connections,
interactions, and users are never stored in Redis.

### When Redis is down

Every Redis call goes through `OptionalRedis.run` ([app/db/redis_client.py](app/db/redis_client.py)).
On any Redis error it logs a warning, returns `None`, and skips Redis for 5
seconds so requests don't each wait out a timeout. Callers treat `None` as
"no Redis": rate limits let the request through and the cache acts as a
miss. `/health` reports `"redis": "ok" | "down" | "disabled"` but stays 200,
so a Redis outage never makes Kubernetes restart healthy API pods.

### Rate limits

[app/api/rate_limit.py](app/api/rate_limit.py) uses a fixed window: `INCR`
the key, and on the window's first request give it an expiry with
`EXPIRE ... NX`, all in one `MULTI` round trip. Past the limit the API
returns **429** with `Retry-After` set to the key's remaining TTL.

| Endpoint | Limit |
|----------|-------|
| `POST /auth/login` | 10 per email per 15 min, and 30 per client IP per minute |
| `POST /connections/enrich` | 30 per user per hour |

Counters live in Redis rather than in the API process, so the limit holds
across any number of API replicas.

The per-IP limit needs the real client IP, but behind Traefik/ALB and nginx
the TCP peer is always a proxy. The Docker image sets `FORWARDED_ALLOW_IPS`
to the private ranges, so uvicorn walks `X-Forwarded-For` from the right and
takes the first public address; a client can't dodge the limit by sending its
own header. In docker compose, requests to `localhost:8000` all appear as the
Docker gateway (`172.x.x.x`) and share one per-IP counter; the per-email
limit is unaffected.

### Enrichment cache

`_enrich_cached` in [app/services/linkedin_enrichment.py](app/services/linkedin_enrichment.py)
is cache-aside: `GET` the key, on a miss call the API and `SET` the result
with a 7-day TTL. The key is the normalized profile URL, so
`http://linkedin.com/in/x/` and `https://www.linkedin.com/in/x` share an
entry, and it is shared across users because a public profile looks the same
to everyone. Failed calls and the no-API slug fallback are never cached. The
cached responses contain email and phone numbers, which is why Redis has a
password and is only reachable inside the compose network or cluster.

### Benchmark

```powershell
docker run --rm -d --name bench-redis -p 6380:6379 redis:7
py scripts/bench_redis.py --redis-url redis://localhost:6380/0
docker stop bench-redis
```

A stub enrichment API that takes 500 ms stands in for the real provider.
Results on a dev laptop (20 requests each):

| Scenario | p50 ms | p95 ms |
|---|---|---|
| Enrich, no Redis | 519 | 592 |
| Enrich, Redis cold cache (miss) | 523 | 541 |
| Enrich, Redis warm cache (hit) | **2.6** | **4.3** |
| Login, no Redis | 287 | 306 |
| Login, with Redis rate limit | 246 | 315 |

A cache hit removes the outside call entirely; a miss costs one extra Redis
round trip, too small to see. Login is dominated by bcrypt (deliberately
slow password hashing), so the rate-limit check doesn't show up at all; the
two login rows differ only by noise.

### Look inside

```powershell
docker compose exec redis redis-cli -a redis-dev-password
```

```text
SCAN 0 MATCH linktrace:* COUNT 100     # list keys
TTL linktrace:rl:login-email:you@example.com
GET linktrace:enrich:v1:https://www.linkedin.com/in/someone
MONITOR                                # watch every command live; Ctrl+C to stop
FLUSHDB                                # safe: everything here is disposable
```

In docker compose Redis has no host port and the password comes from
`REDIS_PASSWORD` (default `redis-dev-password`). On the local k3d cluster it
runs from [k8s/overlays/local/redis.yaml](k8s/overlays/local/redis.yaml);
a real environment should use a managed Redis and only change `REDIS_URL`.

### What Redis is deliberately not doing

- **Caching connections, timelines, or the per-request user lookup.** Every
  write would have to delete the matching cache entries, and a missed one
  shows a user stale data. These queries hit indexes and take about a
  millisecond, so there is nothing to win yet.
- **Running the reminder worker.** Postgres already is the queue
  (`FOR UPDATE SKIP LOCKED`, idempotent enqueue) and survives crashes. A
  Redis queue would be less reliable, not more.

### Scaling to many users

In order, and only when measurements say so:

1. **More API replicas.** Rate limits already work across them, and migrations
   already run in a one-off Job ([k8s/base/migrate-job.yaml](k8s/base/migrate-job.yaml)),
   so the HPA in [k8s/base/api-hpa.yaml](k8s/base/api-hpa.yaml) just needs a
   higher `maxReplicas` (and a bigger node).
2. **Connection pooling** (PgBouncer or RDS Proxy), so many API pods don't
   exhaust Postgres connections.
3. **A read replica** for heavy read endpoints.
4. **Caching specific reads**, chosen by profiling slow endpoints, with
   explicit invalidation on every write path.
5. **Managed, highly available Redis** once rate limiting matters enough
   that a Redis outage (limits switched off) is no longer acceptable.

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

Lint (what the CI `lint` job runs for Python):

```bash
pip install ruff==0.14.0
ruff check app tests scripts alembic && ruff format --check app tests scripts alembic
```

## Next steps (not in MVP)

- Push (browser/mobile) notifications for `/reminders/upcoming`
- Relationship health scoring
- AI note summarization
- LLM-assisted column mapping for sheets the import rules can't read
