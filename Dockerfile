# syntax=docker/dockerfile:1

# tsc, Vite and the Remotion bundler run on Node: under Bun's node shim each
# step peaks at 1–1.6 GB instead of ~0.6 GB, which starves small VPS hosts.
FROM node:22-slim AS build
COPY --from=oven/bun:1.4.5 /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN sh scripts/build-id.sh > /app/build-id
RUN bun run build

FROM oven/bun:1.4.5 AS runtime

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3005
ENV DB_PATH=/app/data/listening.db

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 \
    libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 \
    libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2 \
    && rm -rf /var/lib/apt/lists/*

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
RUN bun --no-env-file -e 'import {ensureBrowser} from "@remotion/renderer"; await ensureBrowser(); process.exit(0)'
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-ssr ./dist-ssr
COPY --from=build /app/dist-video ./dist-video
COPY --from=build /app/src ./src
COPY --from=build /app/build-id ./build-id

RUN mkdir -p /app/data && chown -R bun:bun /app
USER bun

EXPOSE 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "src/server/healthcheck.ts"]

CMD ["bun", "src/server/index.ts"]
