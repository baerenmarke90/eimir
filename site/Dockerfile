# syntax=docker/dockerfile:1.7
# Static eimir.de main site. Build context: the repository root (a Git URL works).
#   docker build -f site/Dockerfile -t eimir-site .
# The build uses --production, so it fails while the imprint still has [[PLACEHOLDER]] markers.

# The product preview: the real Web app on recorded demo data (web/preview).
FROM node:26.13.1-bookworm-slim@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9 AS preview

WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/tsconfig.json web/tsconfig.app.json web/tsconfig.node.json web/vite.config.ts web/vite.preview.config.ts ./
COPY web/src src
COPY web/preview preview
RUN npm run build:preview

FROM python:3.15.2-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS build

WORKDIR /src
COPY site site
COPY tools/site tools/site
COPY web/public/fonts web/public/fonts
COPY web/public/identity/favicon/light.png web/public/identity/favicon/light.png
COPY web/public/identity/favicon/dark.png web/public/identity/favicon/dark.png
COPY web/public/identity/app-icon-light.png web/public/identity/app-icon-light.png
COPY web/public/identity/app-icon-dark.png web/public/identity/app-icon-dark.png
COPY web/public/apple-touch-icon.png web/public/apple-touch-icon.png
COPY docs/assets/site docs/assets/site
COPY --from=preview /app/dist-preview web/dist-preview
RUN python tools/site/build_main_site.py --production

FROM ghcr.io/nginx/nginx-unprivileged:1.31.10@sha256:7927738224266bab96cffa83e8dd1c97c9a31322195671c3654323dd240a8f77

COPY site/nginx.conf /etc/nginx/conf.d/default.conf
COPY site/security-headers.conf /etc/nginx/security-headers.conf
COPY site/security-headers-preview.conf /etc/nginx/security-headers-preview.conf
COPY --from=build /src/site/dist /usr/share/nginx/html

EXPOSE 8080
