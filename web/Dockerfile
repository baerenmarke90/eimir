# syntax=docker/dockerfile:1.7

FROM node:26.13.1-bookworm-slim@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9 AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
ARG EIMIR_BUILD_REVISION=""
ARG EIMIR_APP_VERSION=""
ARG EIMIR_REQUIRE_BUILD_IDENTITY=""
ARG SBS_BUILD_REVISION="unverified-local-checkout"
ARG VITE_EIMIR_API_BASE_URL=""
ARG VITE_EIMIR_DEMO_MODE=""
ARG VITE_EIMIR_DEMO_URL=""
ARG VITE_EIMIR_DEMO_RESET_TIMER=""
ARG VITE_EIMIR_DEMO_RESET_INTERVAL=""
ARG VITE_SBS_API_BASE_URL=""
ARG VITE_SBS_DEMO_MODE=""
ARG VITE_SBS_DEMO_URL=""
ARG VITE_SBS_DEMO_RESET_TIMER=""
ARG VITE_SBS_DEMO_RESET_INTERVAL=""
RUN sh scripts/test_csp_config.sh
# The supported Web-only context consumes the checked-in generated adapter.
# Canonical design/tokens.json drift is validated by the monorepo build/test CI.
RUN export VITE_EIMIR_API_BASE_URL="${VITE_EIMIR_API_BASE_URL:-$VITE_SBS_API_BASE_URL}" \
    VITE_EIMIR_DEMO_MODE="${VITE_EIMIR_DEMO_MODE:-$VITE_SBS_DEMO_MODE}" \
    VITE_EIMIR_DEMO_URL="${VITE_EIMIR_DEMO_URL:-$VITE_SBS_DEMO_URL}" \
    VITE_EIMIR_DEMO_RESET_TIMER="${VITE_EIMIR_DEMO_RESET_TIMER:-$VITE_SBS_DEMO_RESET_TIMER}" \
    VITE_EIMIR_DEMO_RESET_INTERVAL="${VITE_EIMIR_DEMO_RESET_INTERVAL:-$VITE_SBS_DEMO_RESET_INTERVAL}" \
    && revision="${EIMIR_BUILD_REVISION:-$SBS_BUILD_REVISION}" \
    && if [ -n "$EIMIR_APP_VERSION" ]; then export VITE_EIMIR_APP_VERSION="$EIMIR_APP_VERSION"; fi \
    && if printf '%s' "$revision" | grep -Eq '^[0-9a-f]{40}$'; then \
         export VITE_EIMIR_BUILD="$(printf '%s' "$revision" | cut -c1-12)"; \
       fi \
    && EIMIR_REQUIRE_BUILD_IDENTITY="$EIMIR_REQUIRE_BUILD_IDENTITY" npm run build:bundle
RUN mkdir -p dist/.well-known \
    && revision="${EIMIR_BUILD_REVISION:-$SBS_BUILD_REVISION}" \
    && printf '%s\n' "$revision" > dist/.well-known/eimir-revision \
    && cp dist/.well-known/eimir-revision dist/.well-known/sidebyside-revision

FROM ghcr.io/nginx/nginx-unprivileged:1.31.10@sha256:7927738224266bab96cffa83e8dd1c97c9a31322195671c3654323dd240a8f77

ENV NGINX_ENVSUBST_FILTER="^EIMIR_WEB_CSP_CONNECT_ORIGINS$"

COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --chmod=0555 docker-entrypoint.d/19-validate-csp-connect-src.envsh /docker-entrypoint.d/19-validate-csp-connect-src.envsh
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=5s \
  CMD ["curl", "--fail", "--silent", "--show-error", "http://127.0.0.1:8080/healthz"]
