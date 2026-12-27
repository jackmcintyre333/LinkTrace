#!/usr/bin/env bash
# Run one experiment from experiments.yaml on the replica and log timestamps,
# so k6's error spike can be lined up with what was broken and when.
#
#   sudo bash run.sh api-pod-kill        # or any metadata.name in experiments.yaml
#   sudo bash run.sh node-reboot         # reboots the whole replica node
#
# Results go to /opt/chaos-results.log on the node.
set -euo pipefail
export KUBECONFIG=${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}
name=${1:?usage: run.sh <experiment-name>|node-reboot}
log=${CHAOS_LOG:-/opt/chaos-results.log}
here=$(cd "$(dirname "$0")" && pwd)
stamp() { echo "$(date -u +%FT%TZ) $name $*" | tee -a "$log"; }

if [[ $name == node-reboot ]]; then
  stamp "reboot"
  systemctl reboot
  exit 0
fi

# A fault can starve the node until its API server stops answering for a while
# (api-memory did in CI: "TLS handshake timeout" through the port forward).
# Wait for it to come back instead of aborting the run.
api_ok() { kubectl --request-timeout=10s get --raw /readyz >/dev/null 2>&1; }
api_up() {
  api_ok && return 0
  local t0 now
  t0=$(date +%s)
  stamp "Kubernetes API unreachable; waiting up to ${API_WAIT:-600}s" >&2
  until api_ok; do
    now=$(date +%s)
    (( now - t0 < ${API_WAIT:-600} )) || { stamp "ERROR: Kubernetes API still unreachable after ${API_WAIT:-600}s" >&2; return 1; }
    sleep 5
  done
  stamp "Kubernetes API back after $(( $(date +%s) - t0 ))s" >&2
}
# kubectl in the namespace, retried only while the API is unreachable: a real
# failure (timeout, not found) with the API up returns at once.
k() {
  local _
  for _ in 1 2 3; do
    kubectl -n linktrace "$@" && return 0
    api_ok && return 1
    api_up || return 1
  done
  return 1
}

doc_file=$(mktemp)
applied=""
# Never leave a fault behind, whatever stops this script: the next experiment
# would run on top of it.
cleanup() {
  rm -f "$doc_file"
  [[ -n $applied ]] || return 0
  api_up || return 0
  if ! k delete "$kind/$name" --ignore-not-found --timeout=60s >/dev/null 2>&1; then
    k patch "$kind/$name" --type=merge -p '{"metadata":{"finalizers":[]}}' >/dev/null 2>&1 || true
    stamp "WARNING: Chaos Mesh could not confirm the fault was undone; check the pods"
  fi
}
trap cleanup EXIT

k annotate ns linktrace chaos-mesh.org/inject=enabled --overwrite >/dev/null
# Pick the one document with this name out of the multi-document file.
doc=$(awk -v n="name: $name," 'BEGIN{RS="---"} index($0, n){print}' "$here/experiments.yaml")
[[ -n $doc ]] || { echo "no experiment named $name" >&2; exit 1; }
printf '%s\n' "$doc" >"$doc_file"  # a file, so a retried apply can read it again
duration=$(sed -n 's/^  duration: *//p' <<<"$doc")

kind=$(sed -n 's/^kind: *//p' <<<"$doc" | tr '[:upper:]' '[:lower:]')

# A fault that starves the node can restart Chaos Mesh's own controller; its
# webhook then rejects the next apply ("no endpoints available for service
# chaos-mesh-controller-manager"). Wait for it to be ready again first.
api_up
if ! kubectl -n chaos-mesh wait pod -l app.kubernetes.io/component=controller-manager \
  --for=condition=Ready --timeout="${CONTROLLER_WAIT:-300}s" >/dev/null 2>&1; then
  stamp "ERROR: Chaos Mesh controller not ready after ${CONTROLLER_WAIT:-300}s; fault not run" >&2
  exit 1
fi

stamp "start"
applied=1
k apply -f "$doc_file"
# A fault that never lands would read as "survived": check that it did. If
# the check failed because the API went away, ask again once it is back.
injected() { kubectl -n linktrace wait "$kind/$name" --for=condition=AllInjected --timeout=60s >/dev/null 2>&1; }
if ! injected && ! { ! api_ok && api_up && injected; }; then
  stamp "NOT INJECTED - result invalid. Chaos Mesh events:"
  # Indented: report.py reads only the timestamped lines of the log.
  { k describe "$kind/$name" | sed -n '/Events/,$p' | tail -5 | sed 's/^/  /' | tee -a "$log"; } || true
fi
# Pod kills are instant; network/stress run for their duration.
case $duration in
  *m) sleep $(( ${duration%m} * 60 )) ;;
  *s) sleep "${duration%s}" ;;
  *)  sleep 5 ;;
esac
# Deleting waits for Chaos Mesh to undo the fault. If it can't (its finalizer
# hangs), drop the finalizer so the run never blocks, and say so.
api_up
if ! k delete "$kind/$name" --ignore-not-found --timeout=60s >/dev/null 2>&1; then
  k patch "$kind/$name" --type=merge -p '{"metadata":{"finalizers":[]}}' >/dev/null 2>&1 || true
  stamp "WARNING: Chaos Mesh could not confirm the fault was undone; check the pods"
fi
applied=""
stamp "end (fault removed)"

# Recovery: until every app Deployment and Postgres is ready again (counting
# any time the API server itself was down).
start=$(date +%s)
api_up
for w in deploy/api deploy/frontend statefulset/postgres; do
  k rollout status "$w" --timeout=600s >/dev/null || { stamp "NOT RECOVERED: $w not ready within 600s"; exit 1; }
done
stamp "recovered: pods ready $(( $(date +%s) - start ))s after the fault ended"
