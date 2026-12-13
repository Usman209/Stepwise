# Stepwise

Project-based learning platform: learners try first, an AI mentor gives limited hints, teachers stay in control, and every learner proves the skill without AI.

NestJS 11 modular monolith · PostgreSQL + Prisma 7 · Redis · REST `/api/v1` · Swagger at `/api/docs` · Next.js web app.
Architecture and roadmap: [docs/architecture.md](docs/architecture.md).

## Workspace

A pnpm workspace (Node 22.9+, pnpm from `packageManager`; run `corepack enable` once):

| Package | Path | What it is |
|---|---|---|
| `@stepwise/api` | `apps/api` | NestJS API (HTTP). Owns the Prisma schema, migrations and seed. |
| `@stepwise/worker` | `apps/worker` | Background jobs: the API build started with `--mode=worker` (no HTTP). |
| `@stepwise/web` | `apps/web` | Next.js web app (BFF auth, learning, Studio, Teach, admin). |
| `@stepwise/schema` | `packages/schema` | Shared definitions validated with zod. |

From the repo root: `pnpm install`, `pnpm build`, `pnpm test` (unit tests in every package), `pnpm test:e2e` (API against a test database), `pnpm test:ui` (Playwright, against a built web app), `pnpm lint`, `pnpm typecheck`.

**Process modes** (`APP_MODE`, or `--mode=` on the command line):

- `all` (default): HTTP API and job workers in one process. Good for local development; Redis is optional.
- `api`: HTTP only. It never starts job workers or the daily clean-up, even with `RUN_WORKERS=true`.
- `worker`: jobs only, no HTTP server. Needs `REDIS_URL`. Start it with `pnpm start:worker`.

## Quick start (local Node + your own Postgres)

Requires Node 22.9+ and PostgreSQL 15+.

```bash
corepack enable
cp apps/api/.env.example apps/api/.env   # set DATABASE_URL and the secrets
pnpm install                             # also generates the Prisma client
pnpm db:migrate                          # creates the database if missing, applies migrations
pnpm db:seed                             # platform admin (SEED_ADMIN_*) + "Demo University"
pnpm dev:api
```

Open http://localhost:3000/api/docs. Sign in with `POST /api/v1/auth/login`, then click **Authorize** and paste the `accessToken`.

Redis is optional in development. Without `REDIS_URL`, rate limits are kept in memory (fine for one instance).

## Quick start (Docker)

```bash
cp apps/api/.env.example apps/api/.env   # set the JWT secrets and METRICS_TOKEN
docker compose up --build                # postgres, redis, mailpit, migrations, api, worker
```

The API (`APP_MODE=api`) is on port 3000 and the Mailpit UI on 8025. The worker runs the same image with `--mode=worker`. Postgres and Redis are internal to the compose network.

## API scripts

Run them in `apps/api`, or from the root with `pnpm --filter @stepwise/api run <script>`.

| Script | Purpose |
|---|---|
| `start:dev` | Watch mode |
| `build` / `start` / `start:worker` | Compile to `dist/` / run the API / run it as the worker |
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
- **Seed:** `pnpm db:seed` adds "Deploy your first app" (8 steps) to the platform catalog as an unreviewed draft. A platform admin reviews each step and approves it, or set `SEED_AUTO_PUBLISH=true` for a local demo.
- **AI provider:** `AI_PROVIDER=fake` (default) works offline. For Claude, set `AI_PROVIDER=anthropic` and sign in with `ant auth login` (or set `ANTHROPIC_API_KEY`).
- **Jobs:** with `REDIS_URL`, jobs run on BullMQ. Without it they run in-process (dev/test only, not durable).

## Learner engine

- **Enroll:** `POST /tracks/:id/enroll` pins you to that published revision, with one enrollment per track lineage. `GET /me/enrollments` and `GET /enrollments/:id` show progress.
- **Step states:** `locked → available → attempted → checking → passed`. The rules live in one pure, unit-tested function, `apps/api/src/learning/learning-policy.ts`.
  - **Try first:** hints and checks unlock only after `POST …/attempts`. Attempt text is scrubbed of secrets and personal data before it is stored.
  - **Hints:** `POST …/hints` uses one hint from the teacher's ladder, up to the step limit, inside a row lock. With a `question`, the AI mentor rephrases that hint.
    - The mentor never sees solution markers or who the learner is.
    - Its output is guarded against solution markers, code blocks and step-by-step answers.
    - After two failed guards the learner gets the authored hint. Every model reply is stored for audit.
  - **AI modes:** `no_ai` steps refuse hints, and no-AI tests are always `no_ai`. `full_ai` steps also allow `POST …/mentor/messages` (chat).
  - **Budget:** each learner has a daily request and token budget (`AI_LEARNER_DAILY_*`).
- **Checks:** `POST …/check`.
  - Quiz is graded on the server; correct answers are never sent to the client.
  - URL and GitHub checks run as background jobs; poll `GET /check-runs/:id`.
  - URL checks are protected against SSRF: public IPs only, pinned DNS, allow-listed ports, redirects re-validated, a 5 s timeout and a 64 KB cap.
  - A GitHub outage or rate limit is recorded as `error` and does not count against the learner.
- **Evidence and no-AI tests:** `POST …/submissions` puts the step into `checking`. Teacher and peer reviews come in Phase 5.
- **"Why"** is revealed only after the step is passed.

## Teaching and proof

- **Classes (cohorts):** teachers/inst admins create a class on a published track (platform catalog or their own institution's). Learners join with an 8-character code (`XXXX-XXXX`, case and dash ignored; only an HMAC of it is stored, shown once). Per-class AI-mode overrides per step; no-AI tests always stay no-AI.
- **Groups:** mixed-ability groups by snake draft on pre-test scores; builder/reviewer/fixer roles rotate per project. The teacher can rename, move learners and add an external chat link (WhatsApp/Discord); there is no in-app chat.
- **Reviews:** evidence and no-AI submissions go to the teacher queue (`GET /submissions`) or, for `reviewer: "peer"` steps, to group members (`GET /me/peer-reviews`). Approve passes the step; changes requested lets the learner try again. You can't review your own work.
- **No-AI test steps:** the learner starts a timer (`POST …/steps/:id/timer`); the submission records the elapsed time. Late work is recorded, never used to accuse.
- **Pre/post tests:** multiple-choice, timed, no AI, one attempt; answer keys never sent. The post-test opens `delayDays` after the track is completed. A test is locked once anyone has taken it. `GET /cohorts/:id/learning-gain` reports the average normalized gain `(post − pre) / (1 − pre)`.
- **Dashboard:** progress matrix; "needs attention" (≥3 attempts, all hints used, ≥2 failed checks, 48 h inactive): signals, not verdicts, with no grade or cheating fields. Each evidence view is written to the audit log (`learner.evidence_viewed`).
- **Re-teach ideas:** for steps where 2+ learners struggle, the AI (`dashboard.reteach` prompt) sees step content and counts only, with no names and no learner text. The teacher approves or dismisses.
- **Certificates:** claimed after completion. They show first name plus last initial unless the learner consented to their full name. The public page `/certificates/:publicId` has an unguessable 12-character id; it shows the evidence summary and the learning gain (shown as "pending" until the delayed test). Institution staff can revoke one.
- Web: `/teach` (classes, tabs per class), `/teach/reviews`, `/join`, `/reviews`, tests at `/learn/:id/test/pre|post`, public `/certificates/:publicId`.

## Hardening and privacy

- **Rate limits for shared networks:**
  - Signed-in requests are limited per user. The token is verified first, so a forged one gets no bucket of its own.
  - Sign-in and sign-up are limited per IP plus email, so a lab behind one NAT address can log in together while guessing one account's password stays limited.
  - A generous per-IP backstop (`IP_RATE_LIMIT_PER_MIN`) still caps any single address.
  - Web traffic reaches the API through the Next.js BFF. Set the same `BFF_SECRET` in both, and the BFF passes each browser's IP (`x-client-ip`). The API trusts that header only with the secret.
- **Attempts:** an attempt must be at least 30 characters or include pasted output (`ATTEMPT_TOO_SHORT`), so hints can't be unlocked with throwaway text.
- **Mentor output guard:** solution markers are matched on letters and digits only, after Unicode normalization. That catches spacing, hyphens, zero-width characters, full-width letters, reversed text and base64. Shell transcripts, indented code and bulleted or Urdu-numbered walkthroughs count too. There is an adversarial suite with 20 leaks in `guardrails.spec.ts`.
- **Content:** a track can't go to review while a hint, task or planted problem contains one of its own solution markers (`SOLUTION_VISIBLE`).
- **GitHub checks:** retried with backoff on 429, 5xx and network errors; a 403 means the rate limit is exhausted and is not retried. Definitive answers are cached for 20 s, so a class checking at a deadline makes fewer calls.
- **Privacy (`/me`):**
  - `GET /me/export` downloads all your data as JSON (no secrets).
  - `GET /me/access-log` shows which staff opened your process evidence.
  - `DELETE /me` needs your password, or the phrase `DELETE MY ACCOUNT` for Google-only accounts. It deletes enrollments and everything under them (progress, attempts, AI messages, submissions, tests, certificates), memberships and tokens, then anonymises the user row. Platform admins must hand over first.
- **Retention:** runs daily in the worker, or in the single process when there's no Redis. It deletes AI messages older than `AI_MESSAGE_RETENTION_DAYS`, refresh tokens expired over 30 days ago, and expired join-code hashes.

## Tenancy and versions (Phase 7.0)

- **Tenants are institutions.** Tenant-owned rows carry `tenantId`; `NULL` means the platform catalog or a self-learner. Users have no tenant: membership decides it.
- **Row-level security** protects `step_versions`, `rubrics`, `rubric_versions`, `step_submissions`, `submission_attempts`, `decisions`, `submission_check_runs`, `ai_calls` and `audit_logs`. Run tenant work through `prisma.withTenant(tenantId, tx => ...)`: it switches the transaction to the restricted role `stepwise_app` and sets `app.tenant_id`, so even raw SQL sees only that tenant's rows (plus read-only platform content).
- **The database enforces:**
  - `tenantId` matches the parent row;
  - published step versions are immutable;
  - pinning a rubric version locks it;
  - a submission's pinned versions never change;
  - decisions are append-only;
  - attempts are never overwritten.

  Account erasure may delete decisions and attempts after `set_config('app.erasure', 'on', true)`.
- **Reversible migrations:** from this migration on, each one ships a `down.sql`. `test/migrations.e2e-spec.ts` applies, reverts and re-applies them in a scratch database.
- **Production:** the API should log in as `stepwise_app` (`ALTER ROLE stepwise_app LOGIN PASSWORD ...`), keeping the owner login for migrations only. Then no query can switch back to the owner role.

## Submission lifecycle (Phase 7.0.5)

`SubmissionService` (in `apps/api/src/submissions`) is the only code that changes a submission's state:

```
in_progress → submitted → evaluating → passed | changes_requested | failed_checks
changes_requested | failed_checks → submitted        (new attempt, by the learner)
changes_requested | failed_checks → under_appeal     (learner appeals)
passed → under_appeal                                (teacher disputes a pass)
under_appeal → passed | overridden | changes_requested (teacher only; overridden is final)
```

- **Who decides:**
  - The learner hands in and appeals.
  - The system starts checking and records failed checks. It passes a step only when the pass rule is `automatic`.
  - A teacher can always decide.
  - Peers decide only on peer-reviewed steps without a teacher.
  - AI passes only practice steps with `ai_auto`, and only when the institution allows it.
- **Each transition** writes a `decisions` row and an audit entry with before and after states. Handing in adds an attempt.
- **Retries:** repeating the same transition returns the original decision.
- **Errors:** `ILLEGAL_TRANSITION`, `TRANSITION_NOT_ALLOWED`, `SUBMISSION_STATE_CHANGED`, `INVALID_SNAPSHOT`, `INVALID_RUBRIC_SCORES` and `REASON_REQUIRED`.

## Hand-in snapshots (Phase 7.0.7)

`SnapshotBuilder` (in `apps/api/src/snapshots`) freezes what a learner hands in. Reviewers, checks and appeals read the snapshot, never live state.

- **Input:** `HandInAnswers` from `@stepwise/schema` (shared with the web app). The builder checks it against the step's hand-ins and lists every problem at once, before any external call.
- **Per hand-in type:**
  - Multiple choice: the selected option ids, in the step's order.
  - Written text and pasted output: normalized (Unicode NFC, `\n` line endings), then hashed with SHA-256.
  - GitHub: commit SHA, tree SHA and push time of the step's branch. The push time comes from GitHub's push activity, not from the commit date. The repo must be public. Wrong links or branches are the learner's to fix; GitHub outages or a push not yet visible ask them to retry.
  - Files: must be in the learner's own upload area. Each file is streamed once for its SHA-256 and size, and its kind is detected from magic bytes, never from the name. Text must be valid UTF-8 without NUL bytes.
  - Links: recorded as `blocked`. In Phase 0 no link is fetched; the real fetcher will use the SSRF-safe client.
- **Deterministic:** the same answers, external facts and clock always give the same snapshot, in whatever order answers or files arrive.

## Web app (apps/web)

Next.js 16 (App Router) on port 3001. Plain CSS with no UI library or web fonts, built mobile-first for slow connections. Supports English and Urdu (RTL).

```bash
cp apps/web/.env.example apps/web/.env.local   # API_URL=http://localhost:3000
pnpm dev:web                                   # http://localhost:3001  (API must be running on :3000)
```

- **Auth (backend-for-frontend):** Next route handlers under `/bff/*` call the API and keep the access and refresh tokens in httpOnly cookies, so browser JavaScript never sees them. `/bff/api/<path>` proxies to `/api/v1/<path>`. It refreshes the session when the access token expires and makes one refresh per token, so parallel tabs don't trip refresh-reuse detection. Mutating requests must come from the app's own origin.
- **Pages:**
  - sign in and register (`?invite=`), Google callback, `/invite/[token]`, profile
  - track catalog and outline, enroll
  - **My learning:** progress per track; the step page has the task, planted problems, safety notes, attempt log, hint ladder, the check (quiz, URL, GitHub, or evidence) with live status, "why" after passing, and mentor chat on full-AI steps
  - **Studio:** create and edit tracks, projects and steps; readiness; submit, approve and revise; AI draft with job polling; review history
  - **Institutions:** members and roles, invitations
- **Language:** the `sw_locale` cookie sets `<html lang dir>` and is forwarded as `Accept-Language`, so API errors are localized too.
- Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test:ui` (Playwright; run `pnpm --filter @stepwise/web exec playwright install chromium` once).

## Layout

```
apps/api/src/
  config/        typed env validation (app refuses to boot on bad config)
  common/        guards, error filter, validation, pagination, rate limits, i18n messages
  prisma/        PrismaService (driver adapter: pg)
  auth/          register/login/refresh/logout, Google OAuth, JWT strategy
  users/         /me
  institutions/  institutions, members, invitations
  content/       tracks, projects, steps, approval workflow, readiness rules
  checks/        check config schemas, validators (quiz, SSRF-safe URL, GitHub)
  ai/            AiProvider (Anthropic, Fake), versioned prompt registry
  ai-authoring/  AI draft jobs and output validation
  learning/      enrollments, step progress, attempts, check runs, submissions
  ai-mentor/     hints and chat: guardrails, budget, prompts
  jobs/          job queue (BullMQ or in-process)
  audit/         append-only audit log
  health/ metrics/
apps/api/prisma/ schema, migrations, seed (seed-data/: sample track)
apps/api/test/   e2e tests (Jest + Supertest)
apps/worker/     worker process (runs the API build with --mode=worker)
apps/web/        Next.js web app (BFF auth, learner catalog, Studio, Teach, institution admin)
apps/web/e2e/    browser tests (Playwright)
packages/schema/ shared zod definitions
```
