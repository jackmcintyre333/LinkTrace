#!/usr/bin/env bash
# Run LinkTrace on a local k3d (k3s-in-Docker) cluster. CI uses this too.
#
#   bash scripts/k8s_local.sh up      # create cluster (if needed), build, deploy
#   bash scripts/k8s_local.sh deploy  # rebuild images and roll the pods
#   bash scripts/k8s_local.sh test    # run pytest + smoke test as pods in the cluster
#   bash scripts/k8s_local.sh down    # delete the cluster and its data
#
# SKIP_BUILD=1 skips `docker build` and imports existing linktrace-*:dev
# images instead (CI builds them itself so it can add registry tags/labels).
# SKIP_PYTEST=1 makes `test` run only the smoke test (CI runs pytest in its
# own job).
#
# Requires: docker, k3d, kubectl.
set -euo pipefail

CLUSTER=linktrace
NAMESPACE=linktrace
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKIP_BUILD="${SKIP_BUILD:-0}"

kctl() {
  kubectl --context "k3d-$CLUSTER" -n "$NAMESPACE" "$@"
}

# import_images IMAGE...
# k3d's default (tools-node) import can lose its tarball and still exit 0,
# which surfaces later as pods stuck pulling a :dev image that doesn't exist.
# Use direct mode, then confirm containerd actually has every image.
import_images() {
  local image missing attempt
  for attempt in 1 2 3; do
    k3d image import -c "$CLUSTER" --mode direct "$@"
    missing=()
    for image in "$@"; do
      docker exec "k3d-$CLUSTER-server-0" ctr -n k8s.io images ls -q \
        | grep -qx "docker.io/library/$image" || missing+=("$image")
    done
    [[ ${#missing[@]} -eq 0 ]] && return 0
    echo "Import attempt $attempt: not in cluster: ${missing[*]}" >&2
  done
  echo "Failed to import images into k3d cluster $CLUSTER" >&2
  return 1
}

build_and_import() {
  if [[ "$SKIP_BUILD" != "1" ]]; then
    docker build --target production -t linktrace-api:dev "$ROOT"
    # Git Bash on Windows rewrites "VITE_API_URL=/api" into
    # "C:/Program Files/Git/api" unless that argument is excluded from path
    # conversion. No-op elsewhere.
    MSYS2_ARG_CONV_EXCL="VITE_API_URL=" docker build --build-arg VITE_API_URL=/api -t linktrace-frontend:dev "$ROOT/frontend"
  fi
  import_images linktrace-api:dev linktrace-frontend:dev
}

apply() {
  # Job templates are immutable, so the migrate Job is recreated on every
  # deploy (Argo CD does the same via its hook-delete-policy).
  kctl delete job migrate --ignore-not-found --wait >/dev/null 2>&1 || true
  kubectl --context "k3d-$CLUSTER" apply -k "$ROOT/k8s/overlays/local"
}

wait_ready() {
  kctl rollout status statefulset/postgres --timeout=180s
  if ! kctl wait --for=condition=complete job/migrate --timeout=180s; then
    kctl logs job/migrate >&2 || true
    return 1
  fi
  for name in deployment/redis deployment/api deployment/frontend; do
    kctl rollout status "$name" --timeout=180s
  done
  echo "LinkTrace is up: http://localhost:8080  (API docs: http://localhost:8080/api/docs)"
}

# run_pod NAME [kubectl run flags...] -- COMMAND...
# Runs a one-off pod from the test image, streams its logs, and exits with
# its result.
run_pod() {
  local name=$1 phase=""
  shift
  kctl delete pod "$name" --ignore-not-found --wait >/dev/null
  kctl run "$name" --image=linktrace-api-test:dev --image-pull-policy=IfNotPresent \
    --restart=Never "$@"
  for _ in $(seq 1 300); do
    phase=$(kctl get pod "$name" -o jsonpath='{.status.phase}')
    [[ "$phase" == "Succeeded" || "$phase" == "Failed" ]] && break
    sleep 2
  done
  kctl logs "$name"
  kctl delete pod "$name" --wait=false >/dev/null
  if [[ "$phase" != "Succeeded" ]]; then
    echo "pod $name finished with phase: ${phase:-unknown}" >&2
    return 1
  fi
}

run_tests() {
  if [[ "$SKIP_BUILD" != "1" ]]; then
    docker build --target test -t linktrace-api-test:dev "$ROOT"
  fi
  import_images linktrace-api-test:dev

  if [[ "${SKIP_PYTEST:-0}" != "1" ]]; then
    run_pod pytest \
      --env=DATABASE_URL=postgresql+psycopg://postgres:postgres@postgres:5432/linktrace \
      --env=SECRET_KEY=test-secret \
      --command -- pytest -v
  fi

  # Through the frontend Service, so the nginx /api proxy is covered too.
  run_pod smoke \
    --command -- python scripts/smoke_test.py --base-url http://frontend/api \
      --email "smoke-$(date +%s)@example.com"
}

case "${1:-}" in
  up)
    if ! k3d cluster get "$CLUSTER" >/dev/null 2>&1; then
      k3d cluster create --config "$ROOT/k8s/k3d-cluster.yaml"
    fi
    build_and_import
    apply
    wait_ready
    ;;
  deploy)
    build_and_import
    apply
    # The tag stays :dev, so restart to pick up the freshly imported images.
    kctl rollout restart deployment/api deployment/frontend
    wait_ready
    ;;
  test)
    run_tests
    ;;
  down)
    k3d cluster delete "$CLUSTER"
    ;;
  *)
    echo "usage: $0 up|deploy|test|down" >&2
    exit 1
    ;;
esac
