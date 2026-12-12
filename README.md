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

## Content engine

- **Tracks → projects → steps.** Every step follows the 6-part template: task, planted problems (0-2), try-first gate, hint ladder, check, and a "why" that unlocks after the check passes.
- **Approval:** `draft → in_review → published → archived`. Authors can draft and submit but never approve. `GET /tracks/:id/readiness` lists what blocks submission. Published content is locked: `POST /tracks/:id/revise` starts a new draft revision, and approving it archives the previous one.
- **AI drafting:** `POST /tracks/:id/ai-draft` queues a job (poll `GET /ai-draft-jobs/:id`). Drafted steps are marked `aiGenerated`, and the track cannot be submitted until a person calls `POST /steps/:id/confirm-review` on each one. Prompts are versioned in the `prompt_versions` table, and every job records provider, model, prompt version and token usage.
- **Learners** see only an outline of published tracks: no hints, answers, "why" or solution markers.
- **Seed:** `npm run db:seed` adds "Deploy your first app" (8 steps) to the platform catalog as an unreviewed draft. A platform admin reviews each step and approves it, or set `SEED_AUTO_PUBLISH=true` for a local demo.
- **AI provider:** `AI_PROVIDER=fake` (default) works offline. For Claude, set `AI_PROVIDER=anthropic` and sign in with `ant auth login` (or set `ANTHROPIC_API_KEY`).
- **Jobs:** with `REDIS_URL`, jobs run on BullMQ. Without it they run in-process (dev/test only, not durable).

## Layout

```
src/
  config/        typed env validation (app refuses to boot on bad config)
  common/        guards, error filter, validation, pagination, rate limits, i18n messages
  prisma/        PrismaService (driver adapter: pg)
  auth/          register/login/refresh/logout, Google OAuth, JWT strategy
  users/         /me
  institutions/  institutions, members, invitations
  content/       tracks, projects, steps, approval workflow, readiness rules
  checks/        check configuration schemas (validators run in Phase 4)
  ai/            AiProvider (Anthropic, Fake), versioned prompt registry
  ai-authoring/  AI draft jobs and output validation
  jobs/          job queue (BullMQ or in-process)
  audit/         append-only audit log
  health/ metrics/
prisma/          schema, migrations, seed (seed-data/: sample track)
test/            e2e tests (Jest + Supertest)
```
