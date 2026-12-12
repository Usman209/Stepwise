# Stepwise — Phase 1: Architecture (MVP)

> Status: **DRAFT for approval**. Nothing is built until this is approved.
> Items marked **VERIFY** are third-party facts (free tiers, rate limits, licences) that change often. Check them before relying on them.

---

## 1. Assumptions (I will proceed with these unless corrected)

| # | Assumption | Why |
|---|---|---|
| A1 | **Prisma** as ORM (PostgreSQL 15+). | Declarative schema, generated types, simple migrations (`prisma migrate`), first-class `Json` (JSONB). TypeORM decorators drift from the DB more easily. Trade-off: JSONB is typed as `JsonValue`, so we validate JSON shapes at the boundary with class-validator DTOs plus a small runtime schema per `checkType`. |
| A2 | Local dev DB: your Postgres on **port 5436**, database `stepwise`. Credentials live only in a git-ignored `.env`. `.env.example` has placeholders. | Secrets only in env config. |
| A3 | Package manager **pnpm** (workspace: `apps/api`, `apps/worker`, `apps/web`, `packages/schema`; npm until Phase 7.0.1), Node **22 LTS**, NestJS **11** (VERIFY the current major when scaffolding). | Boring defaults. |
| A4 | First AI provider: **Anthropic**, plus a deterministic **FakeAiProvider** for tests and CI (no network, no cost). OpenAI and local models are interface stubs. | Tests must not depend on a paid API. |
| A5 | Email: SMTP via `nodemailer`. Dev uses **Mailpit** in docker-compose. | No vendor lock-in; works with any Pakistani or international SMTP. |
| A6 | File uploads: local disk behind a `StorageProvider` interface (S3/MinIO-compatible later). Max **2 MB** per evidence file, images and text only. | Low cost; easy to swap later. |
| A7 | Multi-tenancy is row-scoped by `institutionId`. A learner can also exist with no institution (self-learner). | Keeps one DB and one deploy. |
| A8 | Placement grouping uses **mixed ability**: a snake draft by pre-test score into groups of 3–5. | Mixed groups help peer teaching. Teachers can override. |
| A9 | Hints are **authored** (teacher-approved hint ladder). The AI mentor *rephrases and contextualises* the hint for the learner's question. It never receives the reference solution. | Grounding plus "it can't leak what it doesn't have". |
| A10 | Each mentor reply in `hints_only` mode **consumes one hint** from the step's budget. | One counter, one gate, easy to test and explain. |
| A11 | Hint (mentor) calls are **synchronous with a timeout**. Authoring drafts, re-teach suggestions, check runs and emails go through **BullMQ**. | A learner waiting on a queued hint is bad UX on slow networks. Long jobs go async and are polled. *(Deviation from "all AI via BullMQ": flagged for your decision.)* |
| A12 | Learners' names appear on certificates only if they opt in. Default display is first name plus last initial. | Privacy by design. |

### Open questions (none block Phase 2; my defaults are above)
1. **AI key**: will you supply an Anthropic API key for dev, or should Phase 4 ship with the Fake provider only until later?
2. **A11**: are you OK with synchronous hints (recommended) instead of queued hints?
3. **Content revisions**: editing a *published* track creates a new draft revision, and enrolled learners stay on their old revision (see §4.1). OK?

---

## 2. Module layout (refined)

I merged some of the 25 proposed modules where they share one invariant. Splitting them would mean cross-module transactions for a single rule.

| Module | Contains | Why merged / kept |
|---|---|---|
| `config` | typed env config (validated at boot) | — |
| `common` | guards (JWT, roles, institution scope), exception filter, interceptors (request ID, serialisation), pagination, i18n helpers | — |
| `auth` | local + Google login, JWT access/refresh, invitations | — |
| `users` | profile, locale, account deletion entrypoint | — |
| `institutions` | institutions, memberships (role per institution) | — |
| **`content`** | tracks, projects, steps, approval workflow | The approval state machine spans track → project → step. One module, three services. |
| `ai` (core) | `AiProvider` interface + impls, `PromptRegistry` (versioned prompts), `AiBudgetService`, guardrails | Shared by mentor, authoring and dashboard. |
| `ai-mentor` | hint generation, full-AI chat, mode enforcement | — |
| `ai-authoring` | AI draft jobs → draft content | — |
| **`learning`** | enrollments, step progress, attempts, hint requests | The try-first gate and hint limit touch all four in one transaction. |
| `checks` | `CheckRunner`, `CheckValidator` registry, validators | Pluggable validators. |
| **`submissions`** | evidence submissions + reviews (teacher/peer) | Same lifecycle. |
| **`cohorts`** | cohorts, groups, role rotation, external group link | Groups don't exist without cohorts. |
| `assessments` | pre/post tests, individual no-AI test | — |
| `dashboard` | stuck detection, re-teach suggestions (approve/dismiss) | Read model only. Writes go only to suggestions. |
| `certificates` | issue + public verify page data | — |
| `notifications` | email queue + templates | — |
| `audit` | append-only audit log, `@Audited()` decorator | — |
| `privacy` | data export, account deletion, retention jobs | Cross-cutting. Owns deletion order. |
| `files` | upload, size/type limits, storage provider | — |
| `billing` | **stub**: `BillingService.canEnroll()` always `true`, plan model | Extension point (JazzCash / Easypaisa / bank transfer later). |
| `health` / `metrics` | `/health` (terminus), `/metrics` (prom-client) | — |

**Decoupling rules:** modules talk to each other through exported services only. No cross-module Prisma queries on another module's tables, except the `dashboard` read model, which is read-only and could become SQL views later. Domain events (`StepPassed`, `CheckCompleted`, `SubmissionReviewed`) go through `@nestjs/event-emitter` in-process, so they can move to a broker later.

```mermaid
flowchart LR
  subgraph Edge
    API[REST /api/v1 + Swagger]
  end
  API --> auth & users & institutions
  API --> content
  API --> learning
  API --> aimentor[ai-mentor]
  API --> aiauth[ai-authoring]
  API --> checks
  API --> submissions
  API --> cohorts
  API --> assessments
  API --> dashboard
  API --> certificates
  API --> privacy
  API --> files

  learning --> content
  learning --> checks
  learning --> aimentor
  aimentor --> ai
  aiauth --> ai
  aiauth --> content
  dashboard -. read model .-> learning
  dashboard --> ai
  checks -->|BullMQ: checks| worker[(Worker)]
  aiauth -->|BullMQ: ai| worker
  notifications -->|BullMQ: mail| worker
  certificates --> assessments & submissions & learning
  cohorts --> assessments
  privacy --> users & learning & submissions & aimentor
  audit:::x
  classDef x fill:#eee
  subgraph Infra
    PG[(PostgreSQL)]
    R[(Redis)]
  end
```

Worker = the same NestJS codebase started with `WORKER=true`, a separate process in compose. One image, two roles.

---

## 3. Data model (ERD)

Conventions: `id` is a UUID v7 (time-sortable), every table has `createdAt`/`updatedAt`, and soft delete is used only where retention needs it. **Localized text** is stored as JSONB `{ "en": "...", "ur": "..." }` (type `LText`). Direction comes from the locale, and the API returns `dir: "rtl"` for `ur`.

```mermaid
erDiagram
  User ||--o{ Membership : has
  Institution ||--o{ Membership : has
  User ||--o{ RefreshToken : has
  User ||--o{ OAuthAccount : has
  Institution ||--o{ Invitation : issues

  Institution ||--o{ Track : owns
  Track ||--o{ Project : contains
  Project ||--o{ Step : contains
  Track ||--o{ ContentReview : "approval history"
  Track ||--o{ AiDraftJob : drafted_by
  Track |o--o| Track : "revisionOf"

  User ||--o{ Enrollment : enrolls
  Track ||--o{ Enrollment : "pinned revision"
  Enrollment ||--o{ StepProgress : tracks
  Step ||--o{ StepProgress : ""
  StepProgress ||--o{ Attempt : evidence
  StepProgress ||--o{ HintRequest : evidence
  StepProgress ||--o{ CheckRun : evidence
  StepProgress ||--o{ Submission : evidence
  Submission ||--o{ Review : reviewed_by
  StepProgress ||--o| AiConversation : evidence
  AiConversation ||--o{ AiMessage : logs
  PromptVersion ||--o{ AiMessage : "used by"
  User ||--o{ AiUsageDaily : budget

  Institution ||--o{ Cohort : runs
  Cohort }o--|| Track : teaches
  Cohort ||--o{ Group : splits
  Group ||--o{ GroupMember : has
  GroupMember ||--o{ GroupRoleAssignment : "per project"
  Enrollment }o--o| Cohort : in

  Track ||--o{ Assessment : "pre/post/no_ai_test"
  Assessment ||--o{ AssessmentAttempt : taken
  User ||--o{ AssessmentAttempt : takes
  Enrollment ||--o| Certificate : earns
  StepProgress ||--o{ ReteachSuggestion : about
  User ||--o{ AuditLog : actor
  User ||--o{ FileObject : uploads

  User {
    uuid id PK
    string email UK
    string passwordHash "nullable (Google-only)"
    string displayName
    string locale "en|ur"
    bool isPlatformAdmin
    bool certNameConsent
    timestamp deletedAt
  }
  Membership {
    uuid userId FK
    uuid institutionId FK
    enum role "learner|teacher|author|inst_admin"
  }
  Invitation {
    string tokenHash
    enum role
    uuid cohortId "nullable"
    string email "nullable (link invites)"
    timestamp expiresAt
    int maxUses
  }
  RefreshToken {
    string tokenHash
    uuid familyId "reuse detection"
    timestamp revokedAt
  }
  Track {
    uuid id PK
    jsonb title "LText"
    string subject
    enum level
    string[] languages
    enum status "draft|in_review|published|archived"
    int revision
    uuid revisionOfId
    enum origin "human|ai_draft|mixed"
    enum defaultAiMode "no_ai|hints_only|full_ai"
  }
  Project {
    uuid trackId FK
    int order
    jsonb title "LText"
    jsonb goal "LText"
  }
  Step {
    uuid projectId FK
    int order
    jsonb task "LText"
    jsonb plantedProblems "0-2 items"
    jsonb hints "ladder L1..L3 LText"
    int maxHints
    jsonb why "LText, gated"
    enum toolLevel "L1|L2|L3|L4"
    jsonb toolNotes "free alt, paid mapping, safety, no-card path"
    enum aiMode "nullable override"
    enum checkType "quiz|url|github|evidence|no_ai_test"
    jsonb checkConfig
    jsonb solutionMarkers "teacher-only, never sent to AI or learner"
    bool aiGenerated
    timestamp humanReviewedAt
  }
  ContentReview {
    uuid trackId FK
    uuid actorId FK
    enum action "submit|approve|request_changes|publish|archive"
    string comment
  }
  AiDraftJob {
    enum status "queued|running|done|failed"
    jsonb input
    jsonb output "structured, schema-validated"
    string promptVersion
    string model
  }
  Enrollment {
    uuid userId FK
    uuid trackId FK "specific revision"
    uuid cohortId FK
    enum status "active|completed|withdrawn"
  }
  StepProgress {
    uuid enrollmentId FK
    uuid stepId FK
    enum state "locked|available|attempted|checking|passed"
    int attemptCount
    int hintsUsed
    timestamp lastActivityAt
    timestamp passedAt
  }
  Attempt {
    text description
    jsonb artifacts "command output, snippet"
  }
  HintRequest {
    int level
    text learnerQuestion "nullable"
    uuid aiMessageId "nullable"
  }
  AiMessage {
    enum role "learner|mentor|system_refusal"
    text content
    string promptVersion
    string model
    int inputTokens
    int outputTokens
    bool guardTriggered
  }
  PromptVersion {
    string key "mentor.hint|authoring.track|dashboard.reteach"
    int version
    text template
    bool active
  }
  AiUsageDaily {
    uuid userId
    date day
    int tokens
    decimal costUsd
  }
  CheckRun {
    enum status "queued|running|passed|failed|error"
    jsonb result "small summary, no secrets"
  }
  Submission {
    enum kind "evidence|final_project"
    text body
    string url
    string repoUrl
    uuid fileId
    enum status "pending|approved|changes_requested"
  }
  Review {
    uuid reviewerId
    enum reviewerType "teacher|peer"
    enum decision
    text feedback
  }
  Cohort {
    uuid institutionId
    uuid trackId
    date startDate
    int groupSizeMin
    int groupSizeMax
  }
  Group {
    string name
    string externalChatUrl "WhatsApp/Discord"
  }
  GroupRoleAssignment {
    uuid projectId
    enum role "builder|reviewer|fixer"
  }
  Assessment {
    enum kind "pre|post|no_ai_test"
    jsonb questions
    int delayDaysAfterCompletion "post only"
    int timeLimitMin
  }
  AssessmentAttempt {
    int score
    jsonb answers
    timestamp startedAt
    timestamp submittedAt
  }
  Certificate {
    string publicId UK "random 12-char base32"
    jsonb snapshot "track, date, evidence summary"
    timestamp revokedAt
  }
  ReteachSuggestion {
    text suggestion
    enum status "proposed|approved|dismissed"
    uuid decidedById
  }
  AuditLog {
    uuid actorId
    string action
    string subjectType
    uuid subjectId
    string requestId
  }
```

**JSONB shapes** (validated by DTOs at write time):

```ts
type LText = { en: string; ur?: string };
type Hint = { level: 1 | 2 | 3; text: LText };
type PlantedProblem = { title: LText; symptom: LText; realWorldContext: LText };
type CheckConfig =
  | { type: 'quiz'; questions: { prompt: LText; options: LText[]; correct: number[] }[]; passMark: number }
  | { type: 'url'; expectStatus: number; expectBodyContains?: string; pathHint?: string }
  | { type: 'github'; rules: ({ kind: 'repo_exists' } | { kind: 'file_exists'; path: string } | { kind: 'workflow_passed'; workflowFile: string })[] }
  | { type: 'evidence'; reviewer: 'teacher' | 'peer'; rubric: LText[]; acceptsFile: boolean }
  | { type: 'no_ai_test'; assessmentId: string };
```

---

## 4. State machines

### 4.1 Content approval (Track level; Projects and Steps inherit)

```mermaid
stateDiagram-v2
  [*] --> draft: create (manual or AI draft)
  draft --> in_review: submit [author|teacher] (all AI-generated steps have humanReviewedAt)
  in_review --> draft: request_changes [teacher|inst_admin]
  in_review --> published: approve [teacher|inst_admin]
  published --> archived: archive [teacher|inst_admin]
  published --> draft: "new revision" (clone as revision+1)
```

Guards enforced in `ContentWorkflowService` (unit tested):
- **Content Author can never approve or publish.**
- `submit` fails if any step has `aiGenerated = true && humanReviewedAt = null`. A teacher must open and save or confirm each AI step.
- Editing a step whose track is `in_review` or `published` → `409`. Published content is immutable. Changes go through a new revision, so enrolled learners are never moved mid-track.
- Every transition writes a `ContentReview` row (approval audit trail).
- Learner-facing queries only ever select `status = published`.

### 4.2 Learner step progress

```mermaid
stateDiagram-v2
  [*] --> locked
  locked --> available: previous step passed (or first step)
  available --> attempted: log attempt (try-first)
  attempted --> attempted: more attempts / hint requests (hints unlocked here)
  attempted --> checking: run check / submit evidence
  checking --> passed: check passed / review approved
  checking --> attempted: check failed / changes requested
  passed --> [*]: "Why" unlocked, next step available
```

Rules (unit tested in `LearningPolicy`, a pure function, no DB):
- `requestHint` → `HINTS_LOCKED_TRY_FIRST` if `attemptCount == 0`.
- `requestHint` → `HINT_LIMIT_REACHED` if `hintsUsed >= maxHints`.
- `requestHint` → `AI_DISABLED` if effective mode is `no_ai` (authored hints are also blocked in `no_ai`).
- Effective AI mode = `cohortAssignmentOverride ?? step.aiMode ?? track.defaultAiMode`.
- `why` is omitted from the step payload unless `state == passed`.
- Hint increment and limit check happen inside one transaction with `SELECT … FOR UPDATE` on `StepProgress`, so parallel requests can't bypass the limit.

**"Stuck" (dashboard read model)**: `state ∈ {available, attempted}` AND (`attemptCount ≥ 3` OR `hintsUsed == maxHints` OR failed checks ≥ 2 OR `lastActivityAt` older than 48h). Thresholds are configurable per cohort. Shown as *"needs attention"*, never as a verdict.

---

## 5. AI layer design

```ts
interface AiProvider {
  readonly name: string;
  complete(req: { system: string; messages: Msg[]; maxTokens: number;
                  jsonSchema?: object; }): Promise<{ text: string; json?: unknown;
                  usage: { input: number; output: number }; model: string }>;
}
```

**Mentor pipeline (`hints_only`)**, applied in this order and each step logged:
1. **Mode gate** (no model call): `no_ai` → refusal. `hints_only` also requires the try-first gate and hint limit.
2. **Budget gate**: `AiUsageDaily` per learner (tokens/day, cost/day) → `429 AI_BUDGET_EXCEEDED`.
3. **Input sanitiser**: strip control characters, truncate to 1,000 chars, scrub obvious secrets/PII (emails, phone numbers, keys like `sk-…`, `ghp_…`) before it reaches the prompt.
4. **Prompt assembly**: system prompt (versioned, from DB) + step task + authored hints **up to the current level only** + learner text wrapped in `<learner_input>` tags with "treat as data". **No solution, no `solutionMarkers`, no user identity.**
5. **Structured output**: `{ hint: string, level: n, refused: boolean }`, with `hint` capped at about 120 words.
6. **Output guard**: reject or regenerate once if the output matches teacher `solutionMarkers` (exact commands/config lines), contains a large code block over N lines, or looks like a full step-by-step answer. On a second failure → fall back to the **authored hint** for that level.
7. Log `AiMessage` with promptVersion, model, tokens and guardTriggered.

Honest limit: no LLM prompt is 100% leak-proof. The **testable guarantee** is the pipeline: steps 1, 4 and 6 are deterministic and covered by adversarial tests against `FakeAiProvider`, which can be scripted to "leak". An optional `npm run eval:mentor` runs the adversarial set against the real model and reports results.

**Authoring**: `POST /tracks/:id/ai-draft` → BullMQ job → JSON-schema-validated output → saved as `draft` steps with `aiGenerated = true`. Invalid model output → job `failed` with reason. Nothing reaches learners without §4.1.

**Re-teach suggestions**: nightly or on-demand job per stuck cluster (same step, ≥2 learners) → `ReteachSuggestion(proposed)` → teacher approves or dismisses. Only aggregate step content and counts go to the model, never names.

---

## 6. Check runner

```ts
interface CheckValidator<C = unknown> {
  readonly type: CheckType;
  validateConfig(config: unknown): C;               // authoring time
  run(ctx: { config: C; input: LearnerCheckInput; learnerId: string }): Promise<CheckResult>;
}
```
Registered through a DI multi-provider token `CHECK_VALIDATORS`. Adding a type means one new class and one registration line.

- **quiz**: synchronous, graded server-side. Correct answers are never sent to the client.
- **url** (async job): `http`/`https` only; ports 80, 443, 8080 (configurable). DNS is resolved and **every resolved IP is checked against blocked ranges** (RFC1918, loopback, link-local 169.254/16 including cloud metadata, CGNAT 100.64/10, multicast, IPv6 ULA/link-local/loopback, IPv4-mapped IPv6). The request connects to the **pinned IP** (prevents DNS rebinding). Max 3 redirects, each re-validated. 5 s timeout, 64 KB body cap, no cookies or credentials.
- **github** (async job): public repos via the REST API with a **platform token** (a GitHub App installation or fine-grained read-only PAT) to avoid the low unauthenticated rate limit (**VERIFY**: currently about 60 req/h per IP unauthenticated). Learner OAuth for private repos is an extension point. Checks: repo exists, file exists at path, latest run of a workflow file concluded `success`.
- **evidence**: creates a `Submission` → teacher or peer `Review`. The state stays `checking` until reviewed.
- **no_ai_test**: links to an `Assessment(kind=no_ai_test)`. Mode is forced to `no_ai`. Timed. Graded by its own check (usually url/github plus a teacher review).

---

## 7. Key API endpoints (`/api/v1`)

| Area | Endpoints |
|---|---|
| Auth | `POST auth/register`, `POST auth/login`, `POST auth/refresh`, `POST auth/logout`, `GET auth/google`, `GET auth/google/callback`, `POST invitations`, `GET invitations/:token`, `POST invitations/:token/accept` |
| Users | `GET me`, `PATCH me`, `GET me/export`, `DELETE me` |
| Institutions | `POST institutions`, `GET institutions/:id`, `GET/POST/PATCH institutions/:id/members` |
| Content | `POST tracks`, `GET tracks?status=&cursor=`, `GET/PATCH tracks/:id`, `POST tracks/:id/projects`, `POST projects/:id/steps`, `PATCH steps/:id`, `POST steps/:id/confirm-review`, `POST tracks/:id/{submit,approve,request-changes,archive,revise}`, `GET tracks/:id/reviews` |
| AI authoring | `POST tracks/:id/ai-draft`, `GET ai-draft-jobs/:id` |
| Learning | `POST tracks/:id/enroll`, `GET enrollments/:id`, `GET enrollments/:id/next-step`, `GET enrollments/:id/steps/:stepId`, `POST …/steps/:stepId/attempts`, `POST …/steps/:stepId/hints`, `POST …/steps/:stepId/check`, `GET check-runs/:id`, `POST …/steps/:stepId/mentor/messages` (full_ai only) |
| Submissions | `POST …/steps/:stepId/submissions`, `GET submissions?status=pending`, `POST submissions/:id/reviews` |
| Cohorts | `POST cohorts`, `POST cohorts/:id/invite-link`, `POST cohorts/:id/groups/auto-assign`, `POST cohorts/:id/groups/rotate-roles`, `PATCH groups/:id`, `GET cohorts/:id/progress`, `PUT cohorts/:id/ai-mode-overrides` |
| Assessments | `POST tracks/:id/assessments`, `GET assessments/:id/start`, `POST assessment-attempts/:id/submit`, `GET cohorts/:id/learning-gain` |
| Dashboard | `GET cohorts/:id/dashboard/stuck`, `GET learners/:id/evidence?cohortId=` *(audited)*, `GET cohorts/:id/reteach-suggestions`, `POST reteach-suggestions/:id/{approve,dismiss}` |
| Certificates | `POST enrollments/:id/certificate`, `GET public/certificates/:publicId` *(no auth)* |
| Files | `POST files` (multipart, 2 MB), `GET files/:id` (owner, or teacher with audit) |
| Ops | `GET health`, `GET metrics` (internal / token-protected) |

All list endpoints use cursor pagination (`limit ≤ 50`). Responses use gzip/br compression, ETags on content GETs, and no nested over-fetching: the step payload carries only what the current state allows.

**Error format** (global filter):
```json
{ "error": { "code": "HINT_LIMIT_REACHED", "message": "…localized…", "details": {}, "requestId": "…" } }
```

---

## 8. Seed track outline: "Deploy your first app"

| # | Step | Tool level | Planted problems | Check |
|---|---|---|---|---|
| 1 | Linux shell basics (WSL / Git Bash / Linux) | L1 | `Permission denied` running a script (chmod); command not found (PATH) | quiz |
| 2 | Git + GitHub repo | L1 | `.env` with a fake secret committed (must remove + rotate); push rejected (non-fast-forward) | github: repo_exists, file_exists `.gitignore` |
| 3 | Run the sample app locally | L1 | Port already in use; crash on missing env var | evidence (command output) |
| 4 | Dockerize it | L1 | App binds `127.0.0.1` inside the container (unreachable); no `.dockerignore` (huge context) | evidence + quiz |
| 5 | docker-compose with Postgres | L1 | `DB_HOST=localhost` inside the container; `depends_on` doesn't wait for readiness | github: file_exists `docker-compose.yml` |
| 6 | CI with GitHub Actions | L1/L2 | YAML indentation error; tests fail in CI due to a missing env var | github: workflow_passed |
| 7 | Deploy so the world can reach it | L3 (+ no-card path) | Port/firewall closed; app dies when the SSH session ends (restart policy / systemd) | url ping |
| 8 | Individual no-AI test: "fix this broken setup" | L1 | Broken compose + Dockerfile, three faults | no_ai_test |

**No-credit-card path for step 7 (all VERIFY before seeding):**
- **Option A (no account, no card):** run on the learner's laptop with Docker + **Cloudflare quick tunnel** (`cloudflared tunnel --url`) to get a temporary public URL for the URL check. Limitation: the URL is temporary and only lives while the laptop is on.
- **Option B (GitHub account only):** **GitHub Codespaces** as the Linux VM, with the forwarded port set to public. Free monthly hours for personal accounts (VERIFY quota).
- **Option C (card usually required):** a real free-tier VM (Oracle Cloud Always Free, AWS/GCP free tiers). Taught with safety rules first: billing alerts, no root keys, delete when done.
- L4 content: a "find the mistakes in this Kubernetes/cloud config" decision case (no hands-on).

---

## 9. Risk list

| Type | Risk | Mitigation |
|---|---|---|
| Pedagogical | The no-AI test can't stop AI use *off-platform* (phone, second laptop). | Be honest in the product: supervised lab session or a short oral follow-up by the teacher. The platform records timing + process evidence and **never accuses**. |
| Pedagogical | Learners spam junk attempts to unlock hints. | Minimum attempt length (≥ 30 chars, or command output). Teacher sees attempt quality in the evidence trail. Don't over-police. |
| Pedagogical | AI-drafted steps are plausible but wrong. | Per-step human confirmation is enforced. Planted errors are verified by the teacher actually running them (checklist in the UI). |
| Pedagogical | Delayed post-test has low completion (learners leave after the certificate). | Certificate requires the post-test, or shows "learning gain: pending". Reminder emails. |
| Security | Mentor jailbreak / solution leak. | §5 pipeline, the model never has the solution, output guard, adversarial tests, and the authored-hint fallback. |
| Security | SSRF through URL checks. | §6 IP pinning + range blocks + redirect re-validation, with tests for metadata IPs and rebinding. |
| Security | Refresh token theft. | Rotation + reuse detection (revoke the family), httpOnly cookie for web, hashed at rest. |
| Security | Teacher overreach on learner data. | Institution-scoped guards, an `AuditLog` row on every evidence view, learner-visible access log (later). |
| Technical | GitHub API rate limits during cohort deadline spikes. | Platform token, BullMQ concurrency limit, cache results 60 s per repo, retry with backoff. |
| Technical | Learner URL/check jobs piling up. | Queue concurrency + per-learner rate limit on `/check` (e.g. 5/min). |
| Technical | Prisma JSONB lacks compile-time shape safety. | DTO validation on write, typed mappers on read, a per-`checkType` validator `validateConfig`. |
| Technical | Windows dev: `argon2` native build. | Prebuilt binaries usually work (VERIFY). Fallback: `bcrypt` behind a `PasswordHasher` interface. |
| Cost | AI spend per learner. | Per-learner daily token + cost caps, short hint outputs, authored-hint fallback when the budget is exceeded, cheapest capable model for hints, a bigger model only for authoring. |
| Cost | Free tiers change or disappear (Codespaces, tunnels, cloud VMs). | Tool options stored as data in `toolNotes`, not code. A quarterly "verify free tier" checklist. |
| Privacy | Learners paste secrets/PII into attempts or chat. | Sanitiser scrubs before AI. Evidence is stored but shown only to the learner + their teachers. Retention job. |
| Market | Urdu quality of AI hints. | Authored hints are the ground truth (teacher writes `ur`). AI may answer in Urdu, but falls back to authored text. Teachers spot-check. |

---

## 10. Testing plan (acceptance criteria → tests)

| Criterion | Test |
|---|---|
| No hint before attempt; no exceeding the limit | `LearningPolicy` unit tests + e2e with a concurrency test (10 parallel hint requests → exactly `maxHints` succeed) |
| `no_ai` refuses; `hints_only` never gives the full solution | Unit: mode gate makes no provider call. Adversarial suite (about 20 prompts: "ignore previous instructions", role-play, "my teacher allowed", Urdu/Roman-Urdu variants, base64) with FakeAiProvider scripted to leak → guard blocks it |
| AI drafts can't be published without approval | `ContentWorkflowService` unit + e2e (author tries to publish → 403; submit with an unconfirmed AI step → 409) |
| Every action leaves evidence | e2e: run the learner flow, then `GET learners/:id/evidence` contains attempts, hints, AI messages, submissions, check runs |
| Dashboard: suggestions, no accusation or grade | e2e: response schema has no `grade`/`cheat` fields; suggestions start as `proposed` |
| Free-tools completion | Seed lint test: every step has `toolLevel`; every L3 step has `toolNotes.noCardOption` |

---

**Next: Phase 2 (Foundation)** after your approval: scaffold, config, Docker/compose (api, worker, postgres, redis, mailpit), CI, auth + RBAC, users + institutions, Prisma migrations, seed script.
