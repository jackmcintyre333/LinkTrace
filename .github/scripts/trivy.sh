#!/usr/bin/env bash
# Run Trivy from its official image, pinned by digest, instead of through a
# third-party action: scanner actions are a favourite supply-chain target.
#
#   .github/scripts/trivy.sh <trivy args...>
#
# Run from the repo root; it is mounted at /src. Local images are visible
# through the Docker socket. The vulnerability DB is cached in ~/.cache/trivy.
# TRIVY_USERNAME / TRIVY_PASSWORD, when set, log in to the registry.
#
# To upgrade: pick a release from https://github.com/aquasecurity/trivy/releases
# and take its digest from `docker buildx imagetools inspect ghcr.io/aquasecurity/trivy:<version>`.

set -euo pipefail

image="ghcr.io/aquasecurity/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"

mkdir -p "${HOME}/.cache/trivy"
exec docker run --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "${PWD}:/src" -w /src \
  -v "${HOME}/.cache/trivy:/root/.cache/trivy" \
  -e TRIVY_USERNAME -e TRIVY_PASSWORD \
  "$image" "$@"
