# syntax=docker/dockerfile:1

# ---- build: install all deps, generate Prisma client, compile ----
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- migrate: one-off image with the Prisma CLI (used by compose / deploy jobs) ----
FROM build AS migrate
# Prisma CLI is a dev dependency; reinstall it only in this stage.
RUN npm install --no-save prisma@7.10.1
CMD ["npx", "prisma", "migrate", "deploy"]

# ---- runtime: compiled app + production deps only, non-root ----
FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
