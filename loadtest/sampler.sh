#!/usr/bin/env bash
# Samples what the cluster is doing every INTERVAL seconds (default 10) and
# appends a CSV row, until killed. k6 sees the site from outside; this is the
# inside view the report lines up against it.
#
#   sampler.sh out.csv        (uses $KUBECONFIG; suite.sh starts and stops it)
#
# Columns: unix time; CPU millicores and memory MiB per component (from
# metrics-server, ~15 s resolution); node CPU% and memory%; ready api replicas;
# Postgres connections; total container restarts in the namespace.
set -uo pipefail
out=${1:?usage: sampler.sh out.csv}
ns=${NAMESPACE:-linktrace}
k() { kubectl -n "$ns" --request-timeout=8s "$@"; }

echo "ts,api_cpu_m,api_mem_mi,postgres_cpu_m,postgres_mem_mi,frontend_cpu_m,frontend_mem_mi,redis_cpu_m,redis_mem_mi,node_cpu_pct,node_mem_pct,api_replicas,db_connections,restarts" >"$out"

while true; do
  ts=$(date +%s)
  # `kubectl top` prints e.g. "api-5d9-x  123m  98Mi"; sum per component.
  pods=$(k top pods --no-headers 2>/dev/null | awk '
    { sub(/m$/, "", $2); sub(/Mi$/, "", $3)
      c = $1 ~ /^api-/ ? "api" : $1 ~ /^postgres-/ ? "postgres" : $1 ~ /^frontend-/ ? "frontend" : $1 ~ /^redis-/ ? "redis" : ""
      if (c != "") { cpu[c] += $2; mem[c] += $3 } }
    END { printf "%d,%d,%d,%d,%d,%d,%d,%d", cpu["api"], mem["api"], cpu["postgres"], mem["postgres"],
          cpu["frontend"], mem["frontend"], cpu["redis"], mem["redis"] }')
  node=$(kubectl --request-timeout=8s top node --no-headers 2>/dev/null | awk '{ gsub(/%/, ""); printf "%s,%s", $3, $5; exit }')
  replicas=$(k get deploy api -o jsonpath='{.status.readyReplicas}' 2>/dev/null)
  conns=$(k exec statefulset/postgres -- sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select count(*) from pg_stat_activity where datname = current_database()"' \
    2>/dev/null | tr -d '[:space:]')
  restarts=$(k get pods -o jsonpath='{range .items[*]}{range .status.containerStatuses[*]}{.restartCount}{"\n"}{end}{end}' 2>/dev/null \
    | awk '{ s += $1 } END { print s + 0 }')
  echo "$ts,${pods:-,,,,,,,},${node:-,},${replicas},${conns},${restarts}" >>"$out"
  sleep "${INTERVAL:-10}"
done
