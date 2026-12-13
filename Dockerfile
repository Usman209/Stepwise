# syntax=docker/dockerfile:1
# One image for the API and the worker (same build; the worker runs with --mode=worker).

# ---- build: install the API's deps, generate the Prisma client, compile ----
FROM node:22-slim AS build
ENV CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
# Shared schema package: built by its prepare script during install.
COPY packages/schema packages/schema
RUN pnpm install --frozen-lockfile --filter "@stepwise/api..."
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/nest-cli.json apps/api/
COPY apps/api/src apps/api/src
RUN pnpm --filter @stepwise/api run build

# ---- migrate: one-off image with the Prisma CLI (used by compose / deploy jobs) ----
FROM build AS migrate
WORKDIR /app/apps/api
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# ---- prod-deps: drop dev dependencies (the Prisma client is already compiled into dist) ----
FROM build AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter "@stepwise/api..." --ignore-scripts

# ---- runtime: compiled app + production deps only, non-root ----
FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/schema/node_modules ./packages/schema/node_modules
COPY --from=build --chown=node:node /app/packages/schema/package.json ./packages/schema/package.json
COPY --from=build --chown=node:node /app/packages/schema/dist ./packages/schema/dist
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node apps/api/package.json ./apps/api/
WORKDIR /app/apps/api
USER node
EXPOSE 3000
# The worker (--mode=worker) has no HTTP server: compose turns this check off for it.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
