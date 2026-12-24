# Load and chaos testing

Answers three questions about linktrace.org:

| Question | Test | What answers it |
|---|---|---|
| How many users can it handle? | k6 `load`, then `stress` | Visits/s at which p95 latency passes 2 s or errors pass 5% (`stress` aborts there). Concurrent users ≈ visits/s × 12. |
| What happens if I get a spike of people? | k6 `spike` | Errors and latency during a jump from 0.5 to 20 visits/s in 10 s, and how long until it's back to normal afterwards. |
| How resilient is it? | Chaos Mesh experiments under k6 `steady` | Seconds of errors, and time to recover, when the api, Postgres, Redis or the tunnel dies, the database slows down, Redis drops off the network, or the node reboots. Plus `soak`: what happens once the CPU credits run out. |

**Every test runs against a replica cluster, never prod.** `clone/up.sh` builds a
throwaway copy of prod: same instance type, same k3s, and the live prod
GitOps overlay with the same image digests, Postgres/Redis settings, limits,
HPA and network policies. It's reached through Cloudflare at
`https://demo.linktrace.org`, the same path real users take to
linktrace.org. The only thing done on prod is one read-only measurement
(step 1).

## Tools, and why

- **k6** (Grafana, AGPL-3.0) for load. Tests are code (JS) in git, thresholds
  can abort a run when the site fails, it's light enough to push the load
  from one laptop, and it runs from the official `grafana/k6` Docker image,
  so there's nothing to install. Rejected: **JMeter** (GUI and XML test plans,
  heavier per user, best for non-HTTP protocols this app doesn't have),
  **Locust** (Python, a good fit for this codebase, but needs more machine
  per user and has no built-in pass/fail thresholds), **Gatling** (strong,
  but the free edition is clunkier for one-off CI-less runs). k6's AGPL only
  matters if you offer k6 itself as a service.
- **Chaos Mesh** (CNCF incubating) for faults: pod kill, network delay and
  partition, CPU and memory stress, declared as YAML. It's installed with the
  k3s built-in Helm controller, without dashboard and DNS server, to fit a 2 GB node.
  Rejected: **LitmusChaos** (also CNCF incubating, but its portal needs
  MongoDB, too heavy here), **xk6-disruptor** (archived by Grafana),
  plain kubectl scripts (no latency or stress faults).

## What the code suggests will break first

Hypotheses to confirm or rule out. Each is cheap to fix once a test shows it.

1. **CPU, at a few visits/s.** One t4g.small (2 vCPU), one uvicorn worker per
   api pod, HPA up to 3 pods. Logins use bcrypt, which is slow by design.
2. **Postgres connections.** Each api pod's SQLAlchemy pool allows 5 + 10
   overflow = 15 connections. Postgres allows `max_connections=40`. At 3 api
   pods that's 45, plus the worker and backups: the third pod can hit
   "too many clients" under load.
3. **CPU credits.** The node runs in `standard` credit mode: once its credits
   are spent, each vCPU is throttled to 20%. That's the capacity you can
   sustain, as opposed to the capacity you can burst to. `soak` with
   `CPU_CREDITS=standard` measures it.
4. **A single api pod when idle** (HPA minimum 1). Killing it means errors
   until a new pod is ready, with no failover.
5. **Memory.** 2 GB RAM plus swap, shared with Argo CD, External Secrets and
   Fluent Bit. The CloudWatch memory alarm fires at 90%.

## Runbook

You need AWS CLI credentials (AccountFullAccessRole), the Session Manager
plugin, and Docker. Bash commands; on Windows use Git Bash.

### 1. Measure prod's memory use outside the app (read-only, once)

The replica runs a "ballast" pod that holds this much RAM, so it has no more
headroom than prod:

```sh
aws ssm start-session --target <prod-instance-id>
sudo k3s kubectl top pods -A --no-headers | grep -v ' linktrace ' | awk '{s+=$4} END {print s " Mi"}'
```

### 2. Start the replica

```sh
BALLAST_MB=<from step 1> bash loadtest/clone/up.sh   # CPU_CREDITS=unlimited by default
```

It's ready in about 5 minutes, when the boot log shows `CLONE READY` (the
command to view it is printed). It seeds 50 test accounts with 25 contacts
each. Don't run app-repo CI previews while it's up: they use the same demo
tunnel. It self-terminates after 4 hours (`TTL_MINUTES`).

### 3. Let your IP through Cloudflare

All k6 traffic comes from one IP, which Cloudflare may treat as a bot.
In the dashboard, for the linktrace.org zone:

- **Security → WAF → Custom rules**: add a *Skip* rule,
  `ip.src eq <your IP> and http.host eq "demo.linktrace.org"`, skipping all
  remaining custom rules, rate limiting rules and managed rules.
- **Security → Bots**: if Bot Fight Mode is on, turn it off for the session.
  On the free plan, rules can't skip it.

Undo both when you're done.

### 4. Run the suite

One command runs a whole session from your machine:

```sh
bash loadtest/suite.sh                      # smoke, load, spike, stress (~45 min)
bash loadtest/suite.sh chaos                # steady load while every fault runs (~30 min)
bash loadtest/suite.sh soak                 # 2 h; see "Burst versus sustained" below
K6_ENV="-e VUS=50" bash loadtest/suite.sh load
```

It connects to the replica's cluster through an SSM port forward (no
inbound ports), fetches the test password and the Access token, and for
each profile:

1. records the replica tunnel's request counter;
2. starts `sampler.sh`, which every 10 s logs CPU and memory per component,
   node CPU and memory, ready api replicas, Postgres connections and
   container restarts;
3. runs k6, with a **live dashboard at http://localhost:5665**;
4. reads the tunnel counter again, the CPU credit mode, CloudWatch's CPU
   credit balance, and the app version under test;
5. writes `results/<run>/<profile>/report.html` and adds a row to
   `results/history.csv` and `results/index.html`.

Between profiles it waits 5 minutes (`COOLDOWN`) so the HPA scales back down
and each test starts from the same state. `UP=1` starts the replica first,
and `DOWN=1` terminates it afterwards.

`chaos` installs Chaos Mesh, starts steady load, waits 2 minutes for a
baseline, then runs each experiment in `chaos/experiments.yaml`, 2 minutes
apart (`GAP`; choose a subset with `EXPERIMENTS="api-pod-kill db-latency"`).
`node-reboot` isn't run automatically, because it cuts the port forward. Run it
by hand in an SSM session: `sudo bash /opt/linktrace/loadtest/chaos/run.sh node-reboot`.

If a fault never takes effect, `run.sh` logs `NOT INJECTED - result invalid`
and the report marks that row "ignore", so a fault that didn't happen can't
pass as one the app survived. Pod kills were verified on a local k3s
cluster. The network (`db-latency`, `redis-partition`) and stress
(`api-memory`, `api-cpu`) faults could not be, because Docker Desktop's kernel
lacks what they need. Check the first chaos report for those rows.

To rehearse locally against a k3d cluster:
`LOCAL=1 ACCOUNTS=5 bash loadtest/suite.sh smoke`.

### 5. Tear down

```sh
bash loadtest/clone/down.sh          # --purge also deletes its IAM role
```

Then undo the Cloudflare changes from step 3. Results stay in
`loadtest/results/`, which git ignores; keep or archive the folder.

## Run it from CI

`.github/workflows/chaos-and-load.yml` runs the same session on a GitHub
runner: `UP=1 DOWN=1 bash loadtest/suite.sh <profiles>`, then
`clone/down.sh` again whatever happened. AWS access is through OIDC (no
stored keys), and only one run happens at a time. It never touches prod: the
replica is the only instance it can start, stop or run commands on.

### One-time setup

1. **AWS roles** (in linktrace-infra, applied by you with admin credentials;
   see [the Terraform below](#iam-for-ci)). This adds the CI role
   `linktrace-ci-loadtest`, and creates the replica's instance role
   `linktrace-loadtest-clone` up front, with the workload permissions
   boundary, so CI needs no IAM write access. If you already ran `up.sh`
   by hand, that role exists without the boundary: run
   `bash loadtest/clone/down.sh --purge` before applying (or
   `terraform import` it). After that, don't use `--purge`.
2. **GitHub environment**: Settings → Environments → New environment
   `loadtest`. Limit its deployment branches to `main` and `chaos-and-load`
   (the role trusts any run in this environment). Add the environment
   variable `LOADTEST_ROLE_ARN` =
   `arn:aws:iam::831665361266:role/linktrace-ci-loadtest`. A required
   reviewer is optional: it makes every run wait for an approval.
3. **Turn it on**: Settings → Secrets and variables → Actions → Variables →
   New repository variable `ENABLE_CHAOS_AND_LOAD_TEST` = `true`. With any
   other value (or none) every run shows a single skipped `disabled` job
   and starts nothing.
4. **Cloudflare**: the runner's IP changes every run, so the "skip" rule
   from step 3 can't match an IP. While you use CI runs, match the host
   instead: `http.host eq "demo.linktrace.org"` (Access still guards it),
   and keep Bot Fight Mode off.

### Running it

Actions → *Chaos and load test* → Run workflow. Pick the branch, the
`profiles` (default `smoke load spike stress`; stress always runs last, after chaos) and tick `chaos` to add the
fault run. It also runs on Mondays at 06:00 UTC with the defaults.
GitHub only shows *Run workflow*, and only fires the schedule, once the
workflow file is on the default branch; until then, dispatch it through
the API (`gh workflow run chaos-and-load.yml --ref chaos-and-load`).

The run stops before starting anything if `LOADTEST_ROLE_ARN` is missing, a
CI preview is live on demo.linktrace.org (they share the demo tunnel), or a
replica is already running (one you started by hand: it's yours, so CI
won't use or terminate it). The replica clones the branch the workflow runs
from, and its TTL is set past the job's timeout, so it ends even if every
teardown fails. Timeouts: 175 minutes for the suite and 200 for the job,
or 330 and 355 when `soak` is in the list.

### Results

- **Job summary**: one row per profile from `history.csv`: peak users and
  throughput, capacity within SLO, p95, availability, thresholds and the
  replica-traffic check.
- **`loadtest-results` artifact** (30 days): the whole `results/` folder,
  without the replica's kubeconfig. Unzip and open `index.html`.
- **`loadtest-history` artifact** (90 days): `history.csv`. Each run
  downloads the newest one before it starts, so the run-over-run
  comparison keeps working. If 90 days pass without a run, history starts
  again.

### Cost

Each run is one t4g.small for as long as the run lasts: about $0.02/h, plus
up to about $0.07/h of CPU-credit surplus at full load. The defaults take
about 1.5 h (under $0.15); `chaos` adds about 40 minutes and `soak` 2 h.
The weekly schedule comes to well under $1/month, but prod already uses
about $19 of the $20/month budget: turn the schedule off (or the variable)
if the budget alarm fires. GitHub runner minutes are free on a public repo.

### IAM for CI

This lives in linktrace-infra as `bootstrap/loadtest.tf` (applied by hand
like the rest of `bootstrap/`; first applied 2026-12-22). The CI role is
`arn:aws:iam::831665361266:role/linktrace-ci-loadtest`. Change it there, not
here; the copy below is for reading alongside the workflow.

```hcl
# variables.tf
variable "app_repo" {
  description = "App repository whose load-test workflow may assume linktrace-ci-loadtest."
  type        = string
  default     = "LinkTrace"
}

variable "app_repo_id" {
  description = "Numeric ID of app_repo; GitHub puts it in the OIDC subject."
  type        = string
}

# loadtest.tf
############################################################################
# Load and chaos tests (LinkTrace repo, .github/workflows/chaos-and-load.yml).
# The CI role may only launch, command and terminate instances tagged
# linktrace-loadtest-clone, and read the demo Access token. The replica's
# own role is created here, bounded, so CI never needs IAM write access.
############################################################################
locals {
  app_repo_sub   = "repo:${var.github_owner}@${var.github_owner_id}/${var.app_repo}@${var.app_repo_id}"
  loadtest_clone = "linktrace-loadtest-clone"
  ec2_arn        = "arn:${local.partition}:ec2:${var.region}:${var.account_id}"
  ssm_arn        = "arn:${local.partition}:ssm:${var.region}:${var.account_id}"
}

# The replica's instance role: Session Manager plus the demo tunnel token,
# nothing from prod. Same as loadtest/clone/up.sh would create, plus the
# workload boundary.
data "aws_iam_policy_document" "loadtest_clone_trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "loadtest_clone" {
  name                 = local.loadtest_clone
  description          = "LinkTrace load-test clone (loadtest/clone)"
  assume_role_policy   = data.aws_iam_policy_document.loadtest_clone_trust.json
  permissions_boundary = aws_iam_policy.workload_boundary.arn
}

resource "aws_iam_role_policy_attachment" "loadtest_clone_ssm" {
  role       = aws_iam_role.loadtest_clone.name
  policy_arn = "arn:${local.partition}:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "loadtest_clone_demo_token" {
  name = "demo-tunnel-token"
  role = aws_iam_role.loadtest_clone.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "ssm:GetParameter"
      Resource = "${local.ssm_arn}:parameter/linktrace/prod/cloudflare/demo_tunnel_token"
    }]
  })
}

resource "aws_iam_instance_profile" "loadtest_clone" {
  name = local.loadtest_clone
  role = aws_iam_role.loadtest_clone.name
}

# CI role, bound to the "loadtest" GitHub environment of the app repo.
data "aws_iam_policy_document" "loadtest_trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["${local.app_repo_sub}:environment:loadtest"]
    }
  }
}

resource "aws_iam_role" "loadtest" {
  name                 = "linktrace-ci-loadtest"
  description          = "GitHub Actions load and chaos tests for LinkTrace (replica only, loadtest environment)."
  assume_role_policy   = data.aws_iam_policy_document.loadtest_trust.json
  max_session_duration = 21600 # a soak run takes up to 6 h
}

data "aws_iam_policy_document" "loadtest" {
  statement {
    sid    = "Read"
    effect = "Allow"
    actions = [
      "ec2:DescribeInstances",
      "ec2:DescribeSubnets",
      "ec2:DescribeSecurityGroups",
      "ec2:DescribeInstanceCreditSpecifications",
      "cloudwatch:GetMetricStatistics",
      "ssm:GetCommandInvocation",
    ]
    resources = ["*"]
  }

  # Launch only a t4g.small tagged as the replica.
  statement {
    sid       = "LaunchReplicaInstance"
    effect    = "Allow"
    actions   = ["ec2:RunInstances"]
    resources = ["${local.ec2_arn}:instance/*"]

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/Name"
      values   = [local.loadtest_clone]
    }

    condition {
      test     = "StringEquals"
      variable = "ec2:InstanceType"
      values   = ["t4g.small"]
    }
  }

  statement {
    sid       = "LaunchReplicaVolume"
    effect    = "Allow"
    actions   = ["ec2:RunInstances"]
    resources = ["${local.ec2_arn}:volume/*"]

    condition {
      test     = "StringEquals"
      variable = "aws:RequestTag/Name"
      values   = [local.loadtest_clone]
    }
  }

  statement {
    sid     = "LaunchInputs"
    effect  = "Allow"
    actions = ["ec2:RunInstances"]
    resources = [
      "arn:${local.partition}:ec2:${var.region}::image/*",
      "${local.ec2_arn}:subnet/*",
      "${local.ec2_arn}:security-group/*",
      "${local.ec2_arn}:network-interface/*",
    ]
  }

  statement {
    sid       = "TagOnLaunch"
    effect    = "Allow"
    actions   = ["ec2:CreateTags"]
    resources = ["${local.ec2_arn}:instance/*", "${local.ec2_arn}:volume/*"]

    condition {
      test     = "StringEquals"
      variable = "ec2:CreateAction"
      values   = ["RunInstances"]
    }
  }

  statement {
    sid       = "TerminateReplicaOnly"
    effect    = "Allow"
    actions   = ["ec2:TerminateInstances"]
    resources = ["${local.ec2_arn}:instance/*"]

    condition {
      test     = "StringEquals"
      variable = "ec2:ResourceTag/Name"
      values   = [local.loadtest_clone]
    }
  }

  statement {
    sid       = "PassReplicaRole"
    effect    = "Allow"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.loadtest_clone.arn]

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ec2.amazonaws.com"]
    }
  }

  # up.sh checks the role exists before launching.
  statement {
    sid       = "ReadReplicaRole"
    effect    = "Allow"
    actions   = ["iam:GetRole"]
    resources = [aws_iam_role.loadtest_clone.arn]
  }

  # Commands and the kube API port forward: on the replica only.
  statement {
    sid       = "ReplicaInstanceOnly"
    effect    = "Allow"
    actions   = ["ssm:SendCommand", "ssm:StartSession"]
    resources = ["${local.ec2_arn}:instance/*"]

    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/Name"
      values   = [local.loadtest_clone]
    }
  }

  statement {
    sid       = "RunShellScript"
    effect    = "Allow"
    actions   = ["ssm:SendCommand"]
    resources = ["arn:${local.partition}:ssm:${var.region}::document/AWS-RunShellScript"]
  }

  statement {
    sid       = "PortForward"
    effect    = "Allow"
    actions   = ["ssm:StartSession"]
    resources = ["arn:${local.partition}:ssm:${var.region}::document/AWS-StartPortForwardingSession"]
  }

  # Session IDs start with the role session name (loadtest-<run id>).
  statement {
    sid       = "OwnSessions"
    effect    = "Allow"
    actions   = ["ssm:TerminateSession", "ssm:ResumeSession"]
    resources = ["${local.ssm_arn}:session/loadtest-*"]
  }

  statement {
    sid     = "Parameters"
    effect  = "Allow"
    actions = ["ssm:GetParameter"]
    resources = [
      "${local.ssm_arn}:parameter/linktrace/prod/cloudflare/demo_access_client_id",
      "${local.ssm_arn}:parameter/linktrace/prod/cloudflare/demo_access_client_secret",
      "arn:${local.partition}:ssm:${var.region}::parameter/aws/service/ami-amazon-linux-latest/*",
    ]
  }

  statement {
    sid       = "DecryptViaSsm"
    effect    = "Allow"
    actions   = ["kms:Decrypt"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${var.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "loadtest" {
  name   = "linktrace-ci-loadtest"
  role   = aws_iam_role.loadtest.id
  policy = data.aws_iam_policy_document.loadtest.json
}

# The same explicit denies as the apply role: no big instances or volumes,
# no touching the CI roles, the boundary or the OIDC provider.
resource "aws_iam_role_policy_attachment" "loadtest_cost_ceiling" {
  role       = aws_iam_role.loadtest.name
  policy_arn = aws_iam_policy.cost_ceiling.arn
}

# outputs.tf
output "loadtest_role_arn" {
  value = aws_iam_role.loadtest.arn
}
```

The workload boundary goes on the replica's role, not on
`linktrace-ci-loadtest`: it denies `iam:*` and allows no `ec2:RunInstances`,
`ec2:TerminateInstances` or `cloudwatch:GetMetricStatistics`, so the CI role
couldn't work under it. Like the other `linktrace-ci-*` roles, the CI role
is guarded by its narrow policy and the cost-ceiling denies instead.

## Reading a report

Open `results/index.html` for every run, or a run's `report.html`:

- **Tiles**: peak concurrent users, peak throughput (requests/minute),
  **capacity within SLO**, p95 latency and availability. Capacity is the
  busiest minute in which p95 stayed ≤ 800 ms and errors ≤ 1%, with the
  concurrent users at that moment. It's the number to plan with.
- **Non-functional requirements**: each target with its measured value and
  pass/fail. That covers latency, error rate, k6's thresholds, time outside
  the SLO, and **requests served by the replica**. That last check compares
  what k6 sent with what the replica's own tunnel connector served. Below 95%
  means something else, such as a CI preview, was answering on
  demo.linktrace.org, and the run shouldn't be trusted.
- **Breaking point** (`stress`): when the SLO first stayed broken for 80 s or
  more, and at what load. Shorter blips are counted in "time outside the
  SLO" but don't count as a breaking point.
- **Over time**: users, throughput, latency, errors, CPU per component,
  memory, replicas and Postgres connections on one timeline. Hover any chart
  to read every chart at that moment; fault windows are shaded. Read across
  the charts to find the cause: latency climbing while api CPU sits at about
  1000 m means one uvicorn worker is saturated; errors when connections reach
  40 means the database pool ran out.
- **Resilience** (`chaos`): for each fault, failed requests, disruption (first
  to last failed request), worst latency and recovery time. Disruption is
  what users felt, so trust it over "recovery", which only says when the
  pods reported ready.
- **Raw data**: k6's own dashboard (`dashboard.html`), every request
  (`k6.csv.gz`), the server samples (`server.csv`) and k6's summary.

Timestamps come from two clocks (Docker's VM for k6 and your machine for the
faults), so a fault band can sit a few seconds off its error spike.

## Repeating it

The replica always runs whatever the prod overlay in linktrace-gitops pins,
and every report records that version. To track the numbers over time:

- Run the same suite after each release, or monthly, with the same profiles
  and options. `index.html` lists runs side by side. A drop in capacity or a
  rise in p95 for the same profile and credit mode is a regression in that
  release.
- Change one thing at a time and re-run the same profile to measure it: a
  larger instance, more uvicorn workers, a higher `max_connections`, a
  bigger HPA maximum.
- Keep `SLO_P95_MS` and `SLO_ERROR` in `report.py` fixed once you've chosen
  them; changing them makes old and new runs incomparable.

### Burst versus sustained

The node's CPU runs on credits. The replica starts in `unlimited` mode, which
behaves like prod with a full credit balance. For the throttled figure (prod
after its credits are spent), start the replica with `CPU_CREDITS=standard`,
or switch it while it runs, then repeat `load` or `soak`:
`aws ec2 modify-instance-credit-specification --instance-credit-specification InstanceId=<id>,CpuCredits=standard`.
Each report records the mode and the CloudWatch credit balance.

### Turning users into daily users

Concurrent users ≈ visits per second × 12 (a visit lasts about 12 s). If a
typical user visits once a day for about 2 minutes, each concurrent user at
peak stands for roughly 20 to 50 daily users, depending on how bunched-up
the traffic is.

## How close the replica is to prod

The same: instance type, k3s version, app images (by digest), Postgres and
Redis settings, resource limits, HPA, network policies, and the path through
Cloudflare and a tunnel. It does not run on the CI runner: demo.linktrace.org
is served by whichever machine runs its tunnel connector, which during a test
is the replica. The report's replica-traffic check confirms that on every run.

Different, and the direction each one pushes the numbers:

- Cloudflare Access checks the token at the edge: a few ms more latency than prod.
- cloudflared runs as a sidecar in the frontend pod rather than in its own
  pod. Same CPU, but killing the frontend also cuts the tunnel.
- The ballast pod stands in for Argo CD, External Secrets and Fluent Bit's
  memory, but not their background CPU: the replica is slightly optimistic.
- Postgres starts with only the test data (50 users with 25 contacts each)
  and lives on the root disk instead of a separate EBS volume (both gp3, same
  baseline IOPS).
- No SELinux enforcement and no secrets encryption: negligible for performance.

## Cost

The replica is about $0.02/h, plus up to about $0.07/h of CPU-credit surplus
in `unlimited` mode at full load: under $1 for a 4-hour session. k6 runs on
your machine, so it costs nothing. The ~$19/month prod baseline leaves
little headroom under the $20 cap, so don't let the replica outlive its session.

## Files

- `suite.sh`: one session; `sampler.sh`: cluster samples; `report.py`:
  reports and history (Python standard library only).
- `k6/run.js`, `k6/lib.js`: profiles and the user journey (dashboard, open a
  contact, sometimes add one and log an interaction).
- `seed/seed.py`, `seed/job.sh`: create or delete `loadtest+N@linktrace.org`
  accounts as a Job with the api's image. `up.sh` runs it on the replica.
- `clone/`: `up.sh` / `down.sh`, the boot script, and the overlay over prod.
- `chaos/`: Chaos Mesh install, experiments, `run.sh`.
- `../.github/workflows/chaos-and-load.yml`: runs the suite from CI
  ("Run it from CI").
