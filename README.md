# Stepwise API

Project-based learning platform: learners try first, an AI mentor gives limited hints, teachers stay in control, and every learner proves the skill without AI.

NestJS 11 modular monolith · PostgreSQL + Prisma 7 · Redis · REST `/api/v1` · Swagger at `/api/docs`.
Architecture and roadmap: [docs/architecture.md](docs/architecture.md).

## Quick start (local Node + your own Postgres)

Requires Node 22+ and PostgreSQL 15+.

```bash
cp .env.example .env        # set DATABASE_URL and the secrets
npm install                 # also generates the Prisma client
npm run db:migrate          # creates the database if missing, applies migrations
npm run db:seed             # platform admin (SEED_ADMIN_*) + "Demo University"
npm run start:dev
```

Open http://localhost:3000/api/docs. Sign in with `POST /api/v1/auth/login`, then click **Authorize** and paste the `accessToken`.

Redis is optional in development. Without `REDIS_URL`, rate limits are kept in memory (fine for one instance).

## Quick start (Docker)

```bash
cp .env.example .env        # set the JWT secrets and METRICS_TOKEN
docker compose up --build   # postgres, redis, mailpit, migrations, api
```

The API is on port 3000 and the Mailpit UI on 8025. Postgres and Redis are internal to the compose network.

## Scripts

| Script | Purpose |
|---|---|
| `start:dev` | Watch mode |
| `build` / `start` | Compile to `dist/` / run compiled app |
| `lint`, `typecheck`, `format` | Code quality |
| `test` / `test:cov` | Unit tests (no DB) / with coverage |
| `test:e2e` | End-to-end tests against a separate database (`<db>_test`, or `TEST_DATABASE_URL`). It is created and migrated automatically. |
| `db:migrate` | Create + apply a migration in dev (`prisma migrate dev`) |
| `db:deploy` | Apply migrations in prod/CI (`prisma migrate deploy`) |
| `db:seed` | Idempotent seed |

## Conventions

- **Errors** always look like `{ "error": { "code", "message", "details?", "requestId" } }`. `message` follows `Accept-Language` (`en` or `ur`). Clients should branch on `code`.
- **Pagination**: `?limit=1..50&cursor=<nextCursor>`. Responses are `{ items, nextCursor }`.
- **Request IDs**: send `X-Request-Id` or one is generated. It is echoed in the response header and in error bodies.
- **Auth**: `Authorization: Bearer <accessToken>` (15 min). Refresh with `POST /auth/refresh { refreshToken }`. Refresh tokens rotate on every use, and reusing an old one signs out that whole session family.
- **Google login** (optional): set `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. The browser goes to `/api/v1/auth/google`. After the callback, the web app receives `?code=` at `WEB_URL/auth/callback` and exchanges it via `POST /auth/google/exchange` within 60 s.
- **Roles** are per institution (`learner`, `teacher`, `author`, `inst_admin`) and checked against the database on every request. `isPlatformAdmin` is global.
- **Ops**: `GET /api/v1/health` (public) and `GET /api/v1/metrics` (Prometheus, `Authorization: Bearer $METRICS_TOKEN`).

## Layout

```
src/
  config/        typed env validation (app refuses to boot on bad config)
  common/        guards, error filter, validation, pagination, rate limits, i18n messages
  prisma/        PrismaService (driver adapter: pg)
  auth/          register/login/refresh/logout, Google OAuth, JWT strategy
  users/         /me
  institutions/  institutions, members, invitations
  audit/         append-only audit log
  health/ metrics/
prisma/          schema, migrations, seed
test/            e2e tests (Jest + Supertest)
```
