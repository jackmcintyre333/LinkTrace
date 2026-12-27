#!/usr/bin/env bash
# One repeatable test session against the replica: connect, run the profiles,
# sample the cluster alongside, and write a report per profile plus a history
# of every run (results/index.html).
#
#   bash loadtest/suite.sh                    # smoke load spike stress
#   bash loadtest/suite.sh soak               # any profiles, in this order (stress always last)
#   bash loadtest/suite.sh chaos              # steady load while every fault runs
#   UP=1 DOWN=1 bash loadtest/suite.sh        # also start the replica first, and remove it after
#
# Env:
#   K6_ENV      extra k6 options for every profile, e.g. "-e VUS=50 -e MAX_RATE=40"
#   COOLDOWN    seconds between profiles (default 300: the HPA's scale-down window)
#   EXPERIMENTS chaos experiments to run (default: all in chaos/experiments.yaml)
#   GAP         seconds between chaos experiments (default 120)
#   LOCAL=1     rehearse against a local cluster: uses $KUBECONFIG and
#               BASE_URL (default http://host.docker.internal:8080), no AWS
#
# While a profile runs, k6's live dashboard is at http://localhost:5665.
# Needs: bash, Docker, kubectl, python, and (unless LOCAL=1) the AWS CLI with
# the Session Manager plugin.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
cd "$here"
profiles=("$@")
[[ ${#profiles[@]} -gt 0 ]] || profiles=(smoke load spike stress)
# stress runs until the node breaks, and the node takes a long time to come
# back: run it last, after chaos too, so nothing else is measured on a
# recovering replica.
ordered=()
has_stress=0
for p in "${profiles[@]}"; do
  if [[ $p == stress ]]; then has_stress=1; else ordered+=("$p"); fi
done
(( has_stress )) && ordered+=(stress)
profiles=("${ordered[@]}")
run=$(date -u +%Y%m%d-%H%M)
export AWS_REGION=${AWS_REGION:-us-east-2}
results=$here/results
mkdir -p "$results/$run"
log() { echo "[$(date +%H:%M:%S)] $*"; }

# Paths Docker on Windows understands (Git Bash's /c/... is rewritten otherwise).
hostpath() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }
# On Linux (CI) bind mounts keep host ownership: run k6 as this user so it
# can write its results. Docker Desktop doesn't need it.
k6_user=()
if [[ $(uname -s) == Linux ]]; then k6_user=(--user "$(id -u):$(id -g)"); fi
# In GitHub Actions, keep secret values out of the log.
mask() { if [[ -n ${GITHUB_ACTIONS:-} && -n $1 ]]; then echo "::add-mask::$1"; fi; }

pf_pid=""
cleanup() {
  [[ -n $pf_pid ]] && kill "$pf_pid" 2>/dev/null || true
  [[ -n ${sampler_pid:-} ]] && kill "$sampler_pid" 2>/dev/null || true
  docker rm -f lt-k6 >/dev/null 2>&1 || true
}
trap cleanup EXIT

########################################################################
# Connect
########################################################################
if [[ ${LOCAL:-} == 1 ]]; then
  base_url=${BASE_URL:-http://host.docker.internal:8080}
  instance=""
else
  base_url=${BASE_URL:-https://demo.linktrace.org}
  find_instance() {
    aws ec2 describe-instances --filters Name=tag:Name,Values=linktrace-loadtest-clone Name=instance-state-name,Values=running \
      --query 'Reservations[].Instances[].InstanceId' --output text
  }
  instance=$(find_instance)
  if [[ -z $instance && ${UP:-} == 1 ]]; then
    bash clone/up.sh
    sleep 30
    instance=$(find_instance)
  fi
  [[ -n $instance ]] || { echo "No replica running. Start one with clone/up.sh, or run with UP=1." >&2; exit 1; }

  # Run a shell command on the replica through SSM and print its output.
  on_replica() {
    local id
    id=$(aws ssm send-command --instance-ids "$instance" --document-name AWS-RunShellScript \
      --parameters "commands=[\"$1\"]" --query Command.CommandId --output text)
    for _ in $(seq 60); do
      sleep 3
      local status
      status=$(aws ssm get-command-invocation --command-id "$id" --instance-id "$instance" --query Status --output text 2>/dev/null || true)
      case $status in
        Success) aws ssm get-command-invocation --command-id "$id" --instance-id "$instance" --query StandardOutputContent --output text; return 0 ;;
        Failed|Cancelled|TimedOut) return 1 ;;
      esac
    done
    return 1
  }

  log "waiting for replica $instance to finish booting"
  until on_replica "grep -q 'CLONE READY' /var/log/cloud-init-output.log && echo ok" 2>/dev/null | grep ok >/dev/null; do sleep 20; done

  # Reach its Kubernetes API through an SSM port forward: kubectl, the
  # sampler and the chaos runner then all work from this machine.
  export KUBECONFIG=$results/.kubeconfig
  on_replica "cat /etc/rancher/k3s/k3s.yaml" | sed 's#https://127.0.0.1:6443#https://127.0.0.1:16443#' >"$KUBECONFIG"
  # The SSM session can drop (a fault that starves the node can end it):
  # reopen it whenever it exits, for as long as the suite runs.
  (
    trap 'kill "$child" 2>/dev/null; exit 0' TERM
    while true; do
      aws ssm start-session --target "$instance" --document-name AWS-StartPortForwardingSession \
        --parameters '{"portNumber":["6443"],"localPortNumber":["16443"]}' >>"$results/$run/port-forward.log" 2>&1 &
      child=$!
      wait "$child" || true
      echo "$(date -u +%FT%TZ) port forward exited; reopening" >>"$results/$run/port-forward.log"
      sleep 5
    done
  ) &
  pf_pid=$!
  until kubectl get ns linktrace >/dev/null 2>&1; do sleep 2; done
  log "connected to the replica's cluster"

  export CF_ACCESS_CLIENT_ID CF_ACCESS_CLIENT_SECRET
  CF_ACCESS_CLIENT_ID=$(aws ssm get-parameter --name /linktrace/prod/cloudflare/demo_access_client_id --with-decryption --query Parameter.Value --output text)
  CF_ACCESS_CLIENT_SECRET=$(aws ssm get-parameter --name /linktrace/prod/cloudflare/demo_access_client_secret --with-decryption --query Parameter.Value --output text)
  mask "$CF_ACCESS_CLIENT_ID"
  mask "$CF_ACCESS_CLIENT_SECRET"

  # A CI preview serving demo.linktrace.org at the same time would take part
  # of the traffic. The tunnel counter below catches that after the fact;
  # this warns before.
  if command -v gh >/dev/null && gh run list -R jackmcintyre333/LinkTrace --workflow ci.yml --status in_progress --json name -q '.[].name' 2>/dev/null | grep . >/dev/null; then
    log "WARNING: an app-repo CI run is in progress; if it starts a preview, it shares the demo tunnel"
  fi
fi

export LOADTEST_PASSWORD
LOADTEST_PASSWORD=$(kubectl -n linktrace get secret loadtest -o jsonpath='{.data.LOADTEST_PASSWORD}' | base64 -d)
mask "$LOADTEST_PASSWORD"
accounts=${ACCOUNTS:-50}
version=$(kubectl -n linktrace get deploy api -o jsonpath='{.spec.template.spec.containers[0].image}' | sed 's#.*:\([^@]*\).*#\1#')

# Requests the replica's own tunnel connector has served (cloudflared metrics,
# read through the API server's pod proxy).
tunnel_count() {
  [[ -n $instance ]] || return 0
  # After stress the API server may be down: callers treat failure as "unknown".
  local pod
  pod=$(kubectl -n linktrace get pods -l app.kubernetes.io/name=frontend -o jsonpath='{.items[0].metadata.name}')
  kubectl get --raw "/api/v1/namespaces/linktrace/pods/$pod:2000/proxy/metrics" 2>/dev/null \
    | awk '/^cloudflared_tunnel_total_requests / { printf "%d", $2 }'
}

k6_run() { # k6_run <dir> <profile> [docker run flags...]
  local dir=$1 profile=$2; shift 2
  # shellcheck disable=SC2086
  MSYS_NO_PATHCONV=1 docker run --rm --name lt-k6 "${k6_user[@]}" "$@" -p 5665:5665 \
    -v "$(hostpath "$here"):/lt" \
    -e K6_WEB_DASHBOARD=true -e K6_WEB_DASHBOARD_HOST=0.0.0.0 -e K6_WEB_DASHBOARD_EXPORT="/lt/${dir#"$here"/}/dashboard.html" \
    -e LOADTEST_PASSWORD -e CF_ACCESS_CLIENT_ID -e CF_ACCESS_CLIENT_SECRET \
    grafana/k6:latest run --quiet -e PROFILE="$profile" -e BASE_URL="$base_url" -e ACCOUNTS="$accounts" ${K6_ENV:-} \
    --out "csv=/lt/${dir#"$here"/}/k6.csv.gz" --summary-export "/lt/${dir#"$here"/}/summary.json" /lt/k6/run.js
}

write_meta() { # write_meta <dir> <profile> <start> <end> <tunnel requests>
  local dir=$1 credits="" cw="{}"
  if [[ -n $instance ]]; then
    credits=$(aws ec2 describe-instance-credit-specifications --instance-ids "$instance" \
      --query 'InstanceCreditSpecifications[0].CpuCredits' --output text 2>/dev/null || true)
    # CloudWatch has 5-minute points; ask for the run plus a margin.
    local pts
    pts=$(aws cloudwatch get-metric-statistics --namespace AWS/EC2 --metric-name CPUCreditBalance \
      --dimensions Name=InstanceId,Value="$instance" --statistics Average --period 300 \
      --start-time "$(date -u -d "@$(($3 - 300))" +%FT%TZ)" --end-time "$(date -u -d "@$(($4 + 300))" +%FT%TZ)" \
      --query 'sort_by(Datapoints,&Timestamp)[].Average' --output text 2>/dev/null || true)
    [[ -n $pts && $pts != None ]] && cw="{\"credit_start\": $(awk '{print $1}' <<<"$pts"), \"credit_end\": $(awk '{print $NF}' <<<"$pts")}"
  fi
  cat >"$dir/meta.json" <<EOF
{"profile": "$2", "version": "$version", "cpu_credits": "${credits:-n/a}", "base_url": "$base_url",
 "start": $3, "end": $4, "instance": "$instance", "tunnel_requests": ${5:-null}, "cloudwatch": $cw}
EOF
}

# True once the replica answers end to end again: API server ready, app
# workloads rolled out, and an API request through Cloudflare gets a real
# answer (401 without a token is fine; 0, 502 or 524 is not).
healthy() {
  kubectl --request-timeout=10s get --raw /readyz >/dev/null 2>&1 || return 1
  local w
  for w in deploy/api deploy/frontend statefulset/postgres; do
    kubectl -n linktrace --request-timeout=10s rollout status "$w" --timeout=5s >/dev/null 2>&1 || return 1
  done
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 \
    -H "CF-Access-Client-Id: ${CF_ACCESS_CLIENT_ID:-}" -H "CF-Access-Client-Secret: ${CF_ACCESS_CLIENT_SECRET:-}" \
    "$base_url/api/auth/me" || true)
  [[ $code =~ ^[234][0-9][0-9]$ ]]
}
# A profile that breaks the node (stress does) leaves it unusable for a while:
# wait for it rather than running the next profile against a dead site.
wait_healthy() {
  local t0=$SECONDS
  until healthy; do
    if (( SECONDS - t0 >= ${RECOVER_WAIT:-900} )); then
      log "replica still unhealthy ${RECOVER_WAIT:-900}s after the last profile; skipping the rest"
      return 1
    fi
    sleep 15
  done
  (( SECONDS - t0 > 0 )) && log "replica healthy after $(( SECONDS - t0 ))s"
  return 0
}

########################################################################
# Run
########################################################################
first=1
status=0
for profile in "${profiles[@]}"; do
  if [[ $first == 0 ]]; then log "cooling down ${COOLDOWN:-300}s"; sleep "${COOLDOWN:-300}"; fi
  first=0
  wait_healthy || { status=1; break; }
  dir=$results/$run/$profile
  mkdir -p "$dir"
  before=$(tunnel_count || true)
  bash sampler.sh "$dir/server.csv" & sampler_pid=$!
  start=$(date +%s)
  log "running $profile (live: http://localhost:5665)"

  if [[ $profile == chaos ]]; then
    log "installing Chaos Mesh"
    kubectl apply -f chaos/chaos-mesh.yaml >/dev/null
    until [[ $(kubectl -n chaos-mesh get pods --no-headers 2>/dev/null | grep -c Running) -ge 2 ]]; do sleep 5; done
    experiments=${EXPERIMENTS:-$(sed -n 's/^metadata: {name: \([a-z-]*\),.*/\1/p' chaos/experiments.yaml | tr '\n' ' ')}
    # Background load for as long as the experiments take; stopped below.
    k6_run "$dir" steady -d -e DURATION=6h >/dev/null
    # --rm deletes the container (and its log) if k6 stops: keep a copy.
    docker logs -f lt-k6 >"$dir/k6.log" 2>&1 &
    sleep "${GAP:-120}"  # a clean baseline first
    for e in $experiments; do
      if [[ -z $(docker ps -q -f name=^lt-k6$) ]]; then
        log "background load (k6) has stopped, so faults would run unmeasured; see $dir/k6.log"
        status=1
        break
      fi
      log "fault: $e"
      # One experiment failing must not end the session: log it and go on,
      # so the rest still run and the report is still written.
      if ! CHAOS_LOG=$dir/chaos.log bash chaos/run.sh "$e" 2>&1 | sed -u 's/^/    /'; then
        log "fault $e: run.sh failed (see above); continuing"
      fi
      sleep "${GAP:-120}"
    done
    # It may already have exited (and --rm removed it).
    docker kill --signal=SIGINT lt-k6 >/dev/null 2>&1 || true
    docker wait lt-k6 >/dev/null 2>&1 || true
  else
    k6_run "$dir" "$profile" || log "$profile: k6 exited non-zero (thresholds crossed or aborted); the report shows where"
  fi

  end=$(date +%s)
  kill "$sampler_pid" 2>/dev/null || true
  after=$(tunnel_count || true)
  tunnel=""
  [[ -n $before && -n $after ]] && tunnel=$((after - before))
  write_meta "$dir" "$profile" "$start" "$end" "$tunnel"
  python report.py "$dir" >/dev/null && log "report: $dir/report.html"
done

log "all runs: $results/index.html"
if [[ ${DOWN:-} == 1 && -z ${LOCAL:-} ]]; then bash clone/down.sh; fi
exit "$status"
