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
bash loadtest/suite.sh                      # smoke, load, stress, spike (~45 min)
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
