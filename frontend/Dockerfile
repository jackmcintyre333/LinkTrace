FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build

# Runtime: Chainguard nginx, the only maintained distroless nginx (no shell or
# package manager, runs as nonroot 65532, listens on 8080). Free tier only
# publishes :latest, so it is pinned by digest; bump the digest to pick up
# fixes (Dependabot does this). nginxinc/nginx-unprivileged is non-root but
# still ships busybox; a static file server on distroless/static would mean
# replacing the /api proxy in nginx.conf.
#
# The entrypoint is nginx itself, so pass flags, not a command:
#   docker run --rm --add-host api:127.0.0.1 <image> -t
# No HEALTHCHECK: there is no wget/curl to run one with. Kubernetes uses its
# own HTTP probes (k8s/base/frontend.yaml) and nothing waits on this
# container's health in docker compose.
FROM cgr.dev/chainguard/nginx:latest@sha256:13fd3ad1723f630cf26fa617f87a690cd0e89d097b7bdf035dc3501d48c0906b AS production

COPY nginx.conf /etc/nginx/conf.d/nginx.default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
