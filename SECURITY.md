# Security

## Reporting a vulnerability

Please don't open a public issue. Use **Security → Report a vulnerability** on
this repository (GitHub private vulnerability reporting).

## Automated scanning

| What | Tool | Runs on | Results |
|---|---|---|---|
| Python, TypeScript and workflow code | CodeQL (`security-extended`) | PR, `main`, nightly | Security → Code scanning |
| New dependencies in a PR | Dependency review | PR | PR check |
| Dependencies (pip, npm, base images, actions) | Dependabot | continuously | Security → Dependabot, plus fix PRs |
| Dockerfiles, k8s manifests, secrets (lockfile vulns are Dependabot's; Trivy only gates PRs on them) | Trivy `fs` | PR, `main`, nightly | Code scanning (`trivy-repo`) |
| API and frontend images, as built | Trivy `image` | PR, `main` | Code scanning (`trivy-image-*`) |
| Images production runs (arm64, by digest from `linktrace-gitops`) | Trivy `image` | nightly | Code scanning (`trivy-image-*`, the same category, so each image finding is one alert) |
| Running app, passive | ZAP baseline | PR, `main` | Job summary, `zap-baseline` artifact |
| Running app, active + API | ZAP baseline + API scan on a throwaway k3d cluster | nightly | Issues "ZAP nightly: …", `zap-nightly-*` artifacts |
| Secrets pushed to the repo | GitHub secret scanning + push protection | every push | Security → Secret scanning |

CodeQL, dependency review and the Trivy repo scan are in
`.github/workflows/security.yml`. The image scan and the ZAP baseline are in
`ci.yml`'s `docker-build-and-test` job, which already builds the images and
the cluster. ZAP never scans production.

## What blocks a merge

Only findings that are new, serious and fixable block. Everything else is
reported without blocking.

- **Trivy**: high or critical vulnerabilities with a released fix, in the
  repo or either image. Pull requests only: on `main` it reports but never
  holds back a release.
- **Dependency review**: a PR that adds a dependency with a high or critical
  advisory.
- **CodeQL**: high or critical alerts, through the branch ruleset's code
  scanning rule.
- **ZAP**: only rules set to `FAIL` in `.zap/rules.tsv`.
- **Nightly**: a fixable high/critical vulnerability in the images production
  runs fails the run, which emails whoever last edited the schedule.

## Handling a finding

Look at **Security → Code scanning** (filter by tool or category), **Security →
Dependabot**, and the open "ZAP nightly" issues.

| Severity | Fix within |
|---|---|
| Critical | 7 days |
| High | 30 days |
| Medium | 90 days |
| Low | when convenient |

For each finding:

1. **Fix it.** Usually a version bump: merge the Dependabot PR, or update the
   base image tag in the Dockerfile. Code scanning closes the alert once a
   scan of `main` no longer finds it.
2. **False positive or not reachable.** Dismiss the alert in the Security tab
   with a reason and a comment. For Trivy, also add an entry to
   `.trivyignore.yaml` with a `statement` and an `expired_at` date, so it
   stops blocking PRs and comes back for review when it expires.
3. **No fix available yet.** Leave it open. `--ignore-unfixed` keeps it from
   blocking, and it'll block once a fix ships.
4. **ZAP.** Fix it (most baseline findings are a missing header in
   `frontend/nginx.conf`), then add the rule to `.zap/rules.tsv` as `FAIL` so
   it can't regress. If a rule doesn't apply, mark it `IGNORE` with a comment.

Never dismiss without a reason, and keep every ignore entry dated.

## Upgrading the scanners

Dependabot keeps the GitHub Actions pins up to date. Trivy runs from an image
pinned by digest in `.github/scripts/trivy.sh`; bump it by hand (instructions
in the script). Its vulnerability database downloads fresh on every run.
ZAP uses `ghcr.io/zaproxy/zaproxy:stable`.
