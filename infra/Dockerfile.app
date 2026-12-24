# Two images from one file: "web" serves pages, "worker" does background work and applies migrations.
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_HOME=/opt/corepack PNPM_HOME=/opt/pnpm
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY packages/ packages/
COPY apps/web/ apps/web/
# The build needs values of the right shape. None of them reaches the images: every page reads them when it runs.
RUN KARERA_STANDALONE=1 \
    DATABASE_URL=postgresql://build-only@127.0.0.1:5432/build_only \
    BETTER_AUTH_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')" \
    pnpm --filter @karera/web build

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/web/server.js"]

FROM base AS worker
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/opt/browsers KARERA_MODEL_DIR=/var/lib/karera/models
RUN pnpm install --prod --frozen-lockfile
# The browser comes from the locked Playwright version, so the two always match.
RUN cd apps/web && node node_modules/playwright/cli.js install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /var/lib/karera/models && chown -R node:node /var/lib/karera
COPY packages/ packages/
COPY apps/web/ apps/web/
WORKDIR /app/apps/web
USER node
HEALTHCHECK --interval=10s --timeout=3s --start-period=40s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3101/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--import", "tsx", "worker/index.ts"]
