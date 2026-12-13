# Phase 0: existing features → new model

Every feature shipped in Phases 1–6, and what happens to it in the Phase 7 model built in Tasks 0.1–0.7. **Decisions only: this document changes no code.**

Each decision is marked with where it came from:

- **[verdict]**: decided by the product owner in the Phase 0 verdict or its follow-ups.
- **[proposed]**: proposed here to fill a gap. Treat it as a default to confirm or change before the phase that implements it.

The Phase 7 model in one paragraph:

- Institutions are tenants. Users are global, and memberships give them roles per tenant.
- A track revision is the cohort's "release" pin. Inside it, every step and every rubric has its own versions.
- A learner's work on a step is one `step_submission`. It pins `(step_version, rubric_version)`, moves through a state machine, and records every change as a `decision`.
- Every attempt freezes what was handed in into a snapshot.
- New tables are protected by row-level security (RLS).

---

## 1. Accounts, tenants and roles

| Feature | Today | Phase 7 | Decision |
|---|---|---|---|
| Register, login, refresh, logout, logout-all | `auth`, refresh tokens | Unchanged | Keep as is. [verdict: keep all features] |
| Google sign-in | `OAuthAccount` | Unchanged | Keep. |
| Email login codes | `LoginCode` | Unchanged | Keep. |
| Profile (`/me`) | `users` | Unchanged | Keep. |
| Users | Global `users` table | Still global | **No `tenant_id` on users.** A self-learner has no membership. [verdict] |
| Institutions | `institutions` | Tenants, plus `aiPolicy`, `aiAutoPassAllowed`, `storageQuotaBytes` (added in 0.3) | Keep. One institution is one tenant. |
| Memberships, multi-role | `Membership` with roles `learner`, `teacher`, `author`, `inst_admin` | Same table | Keep the multi-role model. [verdict] |
| Invitations | `Invitation`, `/invite/[token]` | Unchanged | Keep. Invitations stay tenant-owned (see §8 on RLS). |
| Platform admin | `User.isPlatformAdmin` | **super-admin** | Rename in UI and docs only; the flag stays. [verdict] |

**Role mapping** [verdict]:

| Today | Phase 7 |
|---|---|
| platform admin | super-admin |
| `inst_admin` | tenant admin |
| `author` | teacher + `can_publish` |
| `teacher` | teacher |
| `learner` | learner |
| (no membership) | self-learner |

- There is **no global reviewer role**. Reviewing is a per-step capability that comes from the step's pass rule (teacher, peers, AI). [verdict]
- **Not yet in code:** today `author` is still its own role, and `SubmissionService` treats `teacher | author | inst_admin` as teachers. [proposed]
  - Implement `can_publish` as a membership flag, and migrate `author` memberships to `teacher` + `can_publish = true` in 7a.
  - Until then, `author` keeps working as a role.

---

## 2. Content authoring

| Feature | Today | Phase 7 | Decision |
|---|---|---|---|
| Tracks, projects, steps (CRUD, ordering) | `Track`, `Project`, `Step`, with check config as raw JSON | A `Step` row is the step's identity. Its content lives in `step_versions.definition`, a validated `StepDefinition` from `@stepwise/schema`. | Teachers never edit raw JSON. Studio forms produce `StepDefinition`, and the server always validates with `parseStep`. [verdict] |
| Track revisions (`lineageId`, `revision`, `revise`) | A new revision is created when a published track is edited | **Kept as the cohort's release pin** | Enrollments pin a track revision. Inside a revision, each step and each rubric is versioned separately. [verdict] |
| Legacy check types (`quiz`, `github`, `url`, `evidence`, `no_ai_test`) | `Step.checkType` + `checkConfig` | Hand-ins + checks + pass rule | `convertLegacyStep` (0.6) is the single mapping. It is used by the seed and by any later migration of existing tracks. |
| Planted problems, hint ladder, `maxHints`, tool notes, solution markers, "why" | Columns on `Step` | Fields of `StepDefinition` (added in 0.6) | Kept as they are. Solution markers stay teacher-only and are never sent to learners or AI. |
| Rubrics | Lines of text inside the evidence config | `rubrics` + `rubric_versions` with scored criteria | Evidence rubric lines become criteria worth 1 point each (0.6). Teachers can re-weight them in a new rubric version. |
| Draft → in review → published → archived | `TrackStatus`, `ContentReview` | Unchanged at track level | Keep. Publishing a track revision also publishes its step and rubric versions and sets `Step.currentPublishedVersionId`. Only users with `can_publish` (or a tenant admin) may publish. [proposed] |
| AI-generated content must be confirmed by a person | `Step.aiGenerated`, `humanReviewedAt`, `POST steps/:id/confirm-review` | Unchanged | Keep: no AI-drafted step reaches learners without a person confirming it. |
| AI track drafting | `ai-authoring`, `AiDraftJob`, `ai` queue | Output must be a valid `StepDefinition` | Keep. Drafts are validated with `parseStep` before saving. AI calls are logged in `ai_calls` (no secrets or personal data in prompts). [proposed] |
| Prompt versions | `PromptVersion` | Unchanged | Keep. `decisions.aiPromptVersion` records which version produced an AI decision. |
| Track readiness | `GET tracks/:id/readiness` | Reads step versions | Readiness also requires every step to have a valid published version (it must pass `parseStep`). [proposed] |

---

## 3. Learning

| Feature | Today | Phase 7 | Decision |
|---|---|---|---|
| Catalog and enrollment | `/tracks`, `Enrollment` | Unchanged | Keep. The enrollment pins the track revision. |
| Step progress (`locked → available → attempted → checking → passed`) | `StepProgress` | Derived from `step_submissions.state` | `StepProgress` stays for unlocking and the timer. A step counts as passed when its `step_submission` is `passed` or `overridden`. [proposed] |
| Attempts and hand-ins | `Attempt`, legacy `Submission` (text + optional URL) | `step_submissions` + `submission_attempts`, each with a frozen snapshot (0.7) | Every hand-in goes through `SnapshotBuilder`; reviewers see the snapshot, never live state. |
| Automatic checks | `CheckRun`, `checks` queue, `safeFetch`, GitHub checks | `submission_check_runs`, idempotent on `(submission, kind, input hash)` | Checks run against the snapshot. A GitHub check reads the pinned commit, not the branch. Link fetching stays denied until the SSRF-safe fetcher is wired into the snapshot. |
| Timers (no-AI tests) | `POST .../timer` | `timeLimitMinutes` on `no_ai_test` steps | Keep. |
| Hints | `HintRequest`, `HintSource` authored/ai | Hint ladder in the step version; AI per `aiMode` | Authored hints come from the pinned step version. AI hints are allowed only in `practice_full` and `graded_hint`. |
| AI mentor (chat) | `ai-mentor`, `AiMessage`, `AiUsageDaily` | **Deprecated, absorbed into 7.5** | Keep running unchanged until 7.5 replaces it with per-step AI help. No new features until then. [verdict] |
| Cohort AI-mode overrides | `PUT cohorts/:id/ai-mode-overrides` | Mapped to new AI modes | Overrides keep working, translated as `full_ai → practice_full`, `hints_only → graded_hint`, `no_ai → disabled`. An override may only make a step **stricter**, never looser than the step version allows, so pass-rule safety rules still hold. [proposed] |

---

## 4. Review and decisions

| Feature | Today | Phase 7 | Decision |
|---|---|---|---|
| Teacher review | `Review` (teacher), approved / changes requested | `decisions` with `decidedByKind = teacher`, rubric scores and a required reason | Each review is one state transition through `SubmissionService` (0.5). |
| Peer review | `Review` (peer); one approval decides | `peers` rule, `requiredApprovals` 1–2, with teacher fallback after `teacherFallbackHours` | Migrated steps keep 1 approval (0.6). New steps default to 2. |
| Group roles (builder, reviewer, fixer), rotation | `Group`, `GroupRoleAssignment` | Unchanged | Keep. The "reviewer" group role only affects **who is asked first** to review; any eligible learner in the tenant may peer-review a `peers` step. There is no global reviewer role. [proposed, follows the verdict] |
| Appeals | Not in Phases 1–6 | `under_appeal`, resolved by a teacher only | New in 0.5. [verdict] |
| Review queues | `/reviews`, `/teach/reviews`, `GET submissions` | Read `step_submissions` in `submitted` / `under_appeal` | Teacher queues move into the teacher workspace (see §7). |

---

## 5. Teaching and proof

| Feature | Today | Phase 7 | Decision |
|---|---|---|---|
| Cohorts, join codes, groups | `cohorts` module | Unchanged | Keep. |
| Pre/post assessments and learning gain | `Assessment` (pre, post), `AssessmentAttempt`, `GET cohorts/:id/learning-gain` | Unchanged | Keep. |
| Delayed no-AI test | `no_ai_test` check plus `assessmentKey` | A `no_ai_test` step type with `assessmentKey`, AI disabled, a time limit and a teacher decision | Keep the link through `assessmentKey`. The schema guarantees AI is off and a teacher decides. |
| Teacher dashboard: progress, stuck learners, learner evidence | `dashboard` module | Reads `step_submissions`, `decisions`, snapshots | The evidence view shows snapshots and decisions (who decided, why, with which rubric version). |
| Re-teach suggestions | `ReteachSuggestion` | Unchanged | Keep. |
| Certificates | `Certificate.snapshot` (title, revision, dates, evidence summary, learning gain), public verify page, revoke | Plus **`verifiable_evidence_jsonb`** | Add `verifiable_evidence_jsonb`: for each passed step, the step version id, the submission id, the decisive decision and the snapshot hashes. The public verify page shows this evidence; there is no cheat detection. [verdict] Names appear only with `certNameConsent`. |

---

## 6. Platform, privacy and operations

| Feature | Today | Phase 7 | Decision |
|---|---|---|---|
| Audit log | `AuditLog` | Plus `tenantId`, `before`, `after`, RLS (0.3) | Every state change writes an audit row inside the same transaction. |
| Data export (`GET me/export`) | Legacy tables | **Must also include** `step_submissions`, attempts, snapshots, decisions and AI calls about the learner | Extend the export in 7a, before the new tables hold real data. [proposed] |
| Account deletion (`DELETE me`) | Deletes enrollments (cascades), memberships and tokens; anonymizes the user | **Gap:** new tables use `onDelete: Restrict` and are not touched, so a deleted learner's snapshots (their written answers) would remain | Erasure must also delete the learner's `step_submissions` and their attempts, check runs and decisions, using the `app.erasure = 'on'` path from 0.3. Decisions a teacher wrote about other learners stay. Fix in 7a, before any real submission is stored. [proposed] |
| Retention | AI mentor messages, expired refresh tokens | Plus `ai_calls` | Apply the same retention window to `ai_calls` content; keep only metadata (model, prompt version, cost) longer. [proposed] |
| Access log (`GET me/access-log`) | Audit-based | Unchanged | Keep. |
| Background jobs (`ai`, `checks`, `notifications` queues) | BullMQ | API and worker run as separate processes from one image (0.1) | Workers never start in API-only mode, and the worker never opens HTTP (tested). [verdict] |
| Metrics, health | `/metrics`, `/api/v1/health` | Unchanged | Keep. |
| File storage | None before Phase 7 | `StorageProvider` (S3-compatible), uploads checked by magic bytes | Uploads go to the learner's own key prefix in their tenant; the snapshot hashes the bytes (0.7). |

---

## 7. Web app

One web app, with routes `/studio` (people who build and teach) and `/learn` (learners). [verdict]

| Today | Phase 7 |
|---|---|
| `/studio`, `/studio/tracks/[trackId]` | `/studio`. Forms, not JSON. [verdict] |
| `/teach`, `/teach/[cohortId]`, `/teach/[cohortId]/learners/[enrollmentId]`, `/teach/reviews`, `/reviews` (teacher view) | Move under `/studio` (cohorts, learners, review queue). Old URLs redirect. [proposed] |
| `/learn`, `/learn/[enrollmentId]`, `/learn/[enrollmentId]/[stepId]`, `/learn/.../test/[kind]` | `/learn`, reading step versions, hand-ins and snapshots |
| Peer reviews a learner owes (`me/peer-reviews`) | `/learn/reviews` [proposed] |
| `/admin`, `/admin/[institutionId]` | Unchanged (super-admin and tenant admin) |
| `/tracks`, `/certificates/[publicId]`, `/login`, `/register`, `/join`, `/invite/[token]`, `/auth/callback`, `/me` | Unchanged |

Low bandwidth and Urdu/English apply to every page, as today.

---

## 8. Known gaps carried out of Phase 0

1. **RLS on legacy tables.**
   - Today only the Phase 7 tables and `audit_logs` have row-level security.
   - The tenant-owned legacy tables still rely on authorization in application code: `memberships`, `invitations`, `cohorts`, `groups`, `enrollments`, `tracks` and the content under them, `assessments` and `certificates`.
   - Decision [proposed]: add RLS to each table when its feature moves to the new model, and add a test that lists every tenant-owned table without a policy, so the gap stays visible until it is empty.
2. **Legacy submissions and check runs coexisting with the new ones.**
   - Decision [proposed]: from the 7a cut-over, new hand-ins go only to `step_submissions`.
   - Legacy `submissions`, `reviews` and `check_runs` become read-only history, shown in the evidence view and certificates, and are not converted.
   - Steps already passed under the legacy flow stay passed.
3. **The `author` role** is still a role in code (see §1).
4. **Erasure and export** do not cover the new tables yet (see §6).
5. **Link fetching** in snapshots is denied until the SSRF-safe fetcher is wired in (0.7).
6. **Not verified:** the GitHub push-time lookup has only been tested against scripted responses, never the real GitHub API. The Docker image build was not run locally (the Docker daemon was not running).
7. **Production database role.**
   - The API should connect as `stepwise_app` rather than the table owner, because the owner bypasses RLS.
   - This is documented, but not yet enforced in deployment config.
