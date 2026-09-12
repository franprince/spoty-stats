# syntax=docker/dockerfile:1

FROM oven/bun:1.3.5-alpine AS build

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM oven/bun:1.3.5-alpine AS runtime

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3005
ENV DB_PATH=/app/data/listening.db

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY --from=build /app/dist ./dist
COPY --from=build /app/src ./src

RUN mkdir -p /app/data && chown -R bun:bun /app
USER bun

EXPOSE 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "src/server/healthcheck.ts"]

CMD ["bun", "src/server/index.ts"]
