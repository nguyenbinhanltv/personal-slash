# syntax=docker/dockerfile:1
# The site is static and the models are committed, so neither Blender nor a browser is needed here.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY index.html tsconfig.json vite.config.ts ./
COPY public public
COPY src src
# nginx serves the .gz next to each file; the models shrink to well under half.
RUN pnpm build && find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.json' -o -name '*.glb' \) -exec gzip -9 -k {} +

# Runs as uid 101 and writes only to /tmp, so the root filesystem can be read-only.
FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
