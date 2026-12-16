# Deployment

LinkTrace runs on a single k3s node on AWS. It is spread across three repos:

| Repo | Owns | Deploys by |
|---|---|---|
| **LinkTrace** (this repo) | App code, Dockerfiles, `k8s/base` manifests, image builds, releases | `promote` opens a PR in linktrace-gitops |
| **linktrace-infra** | Terraform (AWS resources) and Ansible (node hardening, k3s, Argo CD bootstrap) | Manual approval of the saved plan on `main` |
| **linktrace-gitops** | The prod Kustomize overlay and the Argo CD Applications | Argo CD syncs `main` automatically |

## Release flow

```
feature branch ──PR──► main (this repo)
   lint → build + test on k3d → arm64 build → multi-arch tags
   release: tag vX.Y.Z + GitHub Release (only for feat/fix/breaking commits)
   promote: ⏸ approve in the "prod" environment
        └─► PR in linktrace-gitops: k8s/base?ref=vX.Y.Z, images @sha256 digest
                 └─ you merge ─► Argo CD syncs ─► migrate Job ─► api/frontend roll out
```

1. **Develop and test locally** with `bash scripts/k8s_local.sh up` (see the
   README).
2. **Open a PR.** Commit subjects and the PR title must be Conventional Commits.
   `feat:` releases a minor version, `fix:` a patch, and `!` or `BREAKING CHANGE`
   a major. CI lints, tests on k3d, and posts a preview link.
3. **Merge to `main`.** CI releases `vX.Y.Z` if the commits warrant it.
4. **Approve `promote`** in the run (the "Review deployments" button). It opens
   `chore(release): deploy linktrace vX.Y.Z` in linktrace-gitops.
5. **Merge that PR.** That is the deploy. Watch it with
   `kubectl -n argocd get applications` over Session Manager (see the
   linktrace-infra README).

Prod only ever runs released versions: the overlay pins the manifests to a
release tag and the images to the digest that release built.

## Rolling back

Revert the release PR in linktrace-gitops and merge the revert. Argo CD syncs
the previous version.

Migrations do not roll back on their own. If a release's migration must be
undone, ship a new `fix:` release with a downgrade migration rather than
reverting past it.

## How the app is shaped for production

- **Migrations** run in the `migrate` Job (`k8s/base/migrate-job.yaml`), an
  Argo CD Sync hook in wave -1. The api runs with `RUN_MIGRATIONS=false`. A
  failed migration stops the sync, and the old pods keep serving.
- **Autoscaling.** `k8s/base/api-hpa.yaml` scales the api from 1 to 3 replicas
  at 70% CPU. The node count is fixed at one, with an overnight scale-to-zero
  window; both are set in linktrace-infra.
- **Images** are multi-arch (amd64 for CI and local, arm64 for the Graviton
  node).
- **Secrets** never live in git. In prod, External Secrets Operator reads them
  from AWS SSM Parameter Store (`/linktrace/prod/*`) into `api-secrets`.
- **Logs and analytics.** stdout goes to CloudWatch Logs; business events are
  described in [analytics-events.md](analytics-events.md).

## Required repo settings

- **Secret `GITOPS_PR_TOKEN`:** a fine-grained token with Contents and Pull
  requests read/write on `linktrace-gitops` only.
- **Environment `prod`:** you as required reviewer, deployments only from
  `main`.
- **Ruleset on `main`:**
  - PR required (0 approvals)
  - Conversation resolution
  - Required checks `lint` and `docker-build-and-test`
  - No force pushes or deletions
- **Tag ruleset `v*`:** tags can't be updated or deleted.
