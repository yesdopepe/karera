FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_HOME=/opt/corepack
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/outreach-core/package.json packages/outreach-core/
RUN pnpm install --frozen-lockfile
COPY --chown=node:node apps/web/ apps/web/
COPY --chown=node:node packages/ packages/
# Build-only dummy settings; runtime values are supplied by Compose.
RUN DATABASE_URL=postgresql://build-only@127.0.0.1:5432/build_only \
    BETTER_AUTH_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')" \
    pnpm --filter @karera/web build && chown -R node:node /app/apps/web/.next
USER node
