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

kubectl annotate ns linktrace chaos-mesh.org/inject=enabled --overwrite >/dev/null
# Pick the one document with this name out of the multi-document file.
doc=$(awk -v n="name: $name," 'BEGIN{RS="---"} index($0, n){print}' "$here/experiments.yaml")
[[ -n $doc ]] || { echo "no experiment named $name" >&2; exit 1; }
duration=$(sed -n 's/^  duration: *//p' <<<"$doc")

kind=$(sed -n 's/^kind: *//p' <<<"$doc" | tr '[:upper:]' '[:lower:]')

stamp "start"
kubectl apply -f - <<<"$doc"
# A fault that never lands would read as "survived": check that it did.
if ! kubectl -n linktrace wait "$kind/$name" --for=condition=AllInjected --timeout=60s >/dev/null 2>&1; then
  stamp "NOT INJECTED - result invalid. Chaos Mesh events:"
  kubectl -n linktrace describe "$kind/$name" | sed -n '/Events/,$p' | tail -5 | tee -a "$log"
fi
# Pod kills are instant; network/stress run for their duration.
case $duration in
  *m) sleep $(( ${duration%m} * 60 )) ;;
  *s) sleep "${duration%s}" ;;
  *)  sleep 5 ;;
esac
# Deleting waits for Chaos Mesh to undo the fault. If it can't (its finalizer
# hangs), drop the finalizer so the run never blocks, and say so.
if ! kubectl -n linktrace delete "$kind/$name" --timeout=60s >/dev/null 2>&1; then
  kubectl -n linktrace patch "$kind/$name" --type=merge -p '{"metadata":{"finalizers":[]}}' >/dev/null
  stamp "WARNING: Chaos Mesh could not confirm the fault was undone; check the pods"
fi
stamp "end (fault removed)"

# Recovery: until every app Deployment and Postgres is ready again.
start=$(date +%s)
kubectl -n linktrace rollout status deploy/api --timeout=600s >/dev/null
kubectl -n linktrace rollout status deploy/frontend --timeout=600s >/dev/null
kubectl -n linktrace rollout status statefulset/postgres --timeout=600s >/dev/null
stamp "recovered: pods ready $(( $(date +%s) - start ))s after the fault ended"
