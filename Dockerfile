# syntax=docker/dockerfile:1

FROM oven/bun:1.3.5 AS build

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM oven/bun:1.3.5 AS runtime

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
COPY --from=build /app/dist-video ./dist-video
COPY --from=build /app/src ./src

RUN mkdir -p /app/data && chown -R bun:bun /app
USER bun

EXPOSE 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "src/server/healthcheck.ts"]

CMD ["bun", "src/server/index.ts"]
