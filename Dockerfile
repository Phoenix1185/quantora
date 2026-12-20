# QUANTORA monorepo image: Next.js web app + Telegram bot (same image, different commands).
# Build:  docker build -t quantora .
# Run web: docker compose up -d  (see docker-compose.yml)
FROM node:22-slim AS deps
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate

# Install dependencies first (cached layer)
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/bot/package.json apps/bot/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/brand/package.json packages/brand/package.json
ENV NODE_OPTIONS=--max-old-space-size=1024
RUN pnpm install --frozen-lockfile --child-concurrency=1 --network-concurrency=1

# Copy sources, generate the Prisma client, build Next.js
COPY . .
RUN pnpm --filter @quantora/core db:generate
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
RUN pnpm --filter @quantora/web build

FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    UPLOAD_DIR=/data/uploads
WORKDIR /app
RUN npm install -g pnpm@11.25.0 && \
    mkdir -p /data/uploads && chown -R node:node /data
COPY --from=deps --chown=node:node /app /app
USER node
EXPOSE 3000
EXPOSE 8081
# Default command runs the web app. The bot service overrides it with: pnpm --filter @quantora/bot start
CMD ["pnpm", "--filter", "@quantora/web", "start"]
