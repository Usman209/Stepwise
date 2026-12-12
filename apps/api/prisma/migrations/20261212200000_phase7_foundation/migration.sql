-- CreateEnum
CREATE TYPE "SubmissionState" AS ENUM ('in_progress', 'submitted', 'evaluating', 'passed', 'changes_requested', 'failed_checks', 'under_appeal', 'overridden');

-- CreateEnum
CREATE TYPE "DeciderKind" AS ENUM ('learner', 'teacher', 'peer', 'ai', 'system');

-- CreateEnum
CREATE TYPE "CheckOutcome" AS ENUM ('queued', 'running', 'pass', 'fail', 'error');

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "after" JSONB,
ADD COLUMN     "before" JSONB,
ADD COLUMN     "tenantId" UUID;

-- AlterTable
ALTER TABLE "institutions" ADD COLUMN     "aiAutoPassAllowed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "aiPolicy" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "storageQuotaBytes" BIGINT NOT NULL DEFAULT 5368709120;

-- AlterTable
ALTER TABLE "steps" ADD COLUMN     "currentPublishedVersionId" UUID;

-- CreateTable
CREATE TABLE "step_versions" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "stepId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "publishedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "step_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rubrics" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "trackId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rubrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rubric_versions" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "rubricId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rubric_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "step_submissions" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "learnerId" UUID NOT NULL,
    "stepVersionId" UUID NOT NULL,
    "rubricVersionId" UUID,
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "state" "SubmissionState" NOT NULL DEFAULT 'in_progress',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "step_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_attempts" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "submissionId" UUID NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "state" "SubmissionState" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submission_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisions" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "submissionId" UUID NOT NULL,
    "attemptNo" INTEGER,
    "fromState" "SubmissionState" NOT NULL,
    "toState" "SubmissionState" NOT NULL,
    "decidedByKind" "DeciderKind" NOT NULL,
    "decidedById" UUID,
    "rubricScores" JSONB,
    "reason" VARCHAR(4000) NOT NULL,
    "aiModel" VARCHAR(120),
    "aiPromptVersion" VARCHAR(80),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_check_runs" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "submissionId" UUID NOT NULL,
    "attemptNo" INTEGER,
    "kind" VARCHAR(40) NOT NULL,
    "inputHash" CHAR(64) NOT NULL,
    "status" "CheckOutcome" NOT NULL DEFAULT 'queued',
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "message" VARCHAR(2000),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submission_check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_calls" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "learnerId" UUID,
    "stepId" UUID,
    "kind" VARCHAR(40) NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "model" VARCHAR(120) NOT NULL,
    "promptVersion" VARCHAR(80),
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "costEstimate" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "moderationFlag" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "step_versions_tenantId_idx" ON "step_versions"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "step_versions_stepId_version_key" ON "step_versions"("stepId", "version");

-- CreateIndex
CREATE INDEX "rubrics_tenantId_idx" ON "rubrics"("tenantId");

-- CreateIndex
CREATE INDEX "rubrics_trackId_idx" ON "rubrics"("trackId");

-- CreateIndex
CREATE INDEX "rubric_versions_tenantId_idx" ON "rubric_versions"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "rubric_versions_rubricId_version_key" ON "rubric_versions"("rubricId", "version");

-- CreateIndex
CREATE INDEX "step_submissions_tenantId_state_idx" ON "step_submissions"("tenantId", "state");

-- CreateIndex
CREATE INDEX "step_submissions_stepVersionId_state_idx" ON "step_submissions"("stepVersionId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "step_submissions_learnerId_stepVersionId_key" ON "step_submissions"("learnerId", "stepVersionId");

-- CreateIndex
CREATE INDEX "submission_attempts_tenantId_idx" ON "submission_attempts"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "submission_attempts_submissionId_attemptNo_key" ON "submission_attempts"("submissionId", "attemptNo");

-- CreateIndex
CREATE INDEX "decisions_submissionId_createdAt_idx" ON "decisions"("submissionId", "createdAt");

-- CreateIndex
CREATE INDEX "decisions_tenantId_createdAt_idx" ON "decisions"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "submission_check_runs_tenantId_idx" ON "submission_check_runs"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "submission_check_runs_submissionId_kind_inputHash_key" ON "submission_check_runs"("submissionId", "kind", "inputHash");

-- CreateIndex
CREATE INDEX "ai_calls_tenantId_createdAt_idx" ON "ai_calls"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_calls_learnerId_createdAt_idx" ON "ai_calls"("learnerId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_createdAt_idx" ON "audit_logs"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "steps_currentPublishedVersionId_key" ON "steps"("currentPublishedVersionId");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "steps" ADD CONSTRAINT "steps_currentPublishedVersionId_fkey" FOREIGN KEY ("currentPublishedVersionId") REFERENCES "step_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_versions" ADD CONSTRAINT "step_versions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_versions" ADD CONSTRAINT "step_versions_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "steps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_versions" ADD CONSTRAINT "step_versions_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubrics" ADD CONSTRAINT "rubrics_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubrics" ADD CONSTRAINT "rubrics_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_versions" ADD CONSTRAINT "rubric_versions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_versions" ADD CONSTRAINT "rubric_versions_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "rubrics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_versions" ADD CONSTRAINT "rubric_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_submissions" ADD CONSTRAINT "step_submissions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_submissions" ADD CONSTRAINT "step_submissions_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_submissions" ADD CONSTRAINT "step_submissions_stepVersionId_fkey" FOREIGN KEY ("stepVersionId") REFERENCES "step_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_submissions" ADD CONSTRAINT "step_submissions_rubricVersionId_fkey" FOREIGN KEY ("rubricVersionId") REFERENCES "rubric_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_attempts" ADD CONSTRAINT "submission_attempts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_attempts" ADD CONSTRAINT "submission_attempts_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "step_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "step_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_check_runs" ADD CONSTRAINT "submission_check_runs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_check_runs" ADD CONSTRAINT "submission_check_runs_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "step_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "steps"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ════════════════════ Hand-written: tenant isolation and integrity ════════════════════
-- Tenant-scoped rows are protected by row-level security (RLS) for the role "stepwise_app".
-- The API assumes that role inside withTenant() (SET LOCAL ROLE) after setting app.tenant_id.
-- The table owner (migrations, trigger functions) is not subject to RLS. In production the API
-- should log in as stepwise_app so that no query can leave the tenant (see docs).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stepwise_app') THEN
    CREATE ROLE stepwise_app NOLOGIN;
  END IF;
END $$;

-- Let the migrating user switch to it (a superuser can already).
DO $$
BEGIN
  EXECUTE format('GRANT stepwise_app TO %I', current_user);
EXCEPTION WHEN insufficient_privilege OR duplicate_object OR invalid_grant_operation THEN
  RAISE NOTICE 'could not grant stepwise_app to %: %', current_user, SQLERRM;
END $$;

GRANT USAGE ON SCHEMA public TO stepwise_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stepwise_app;
REVOKE ALL ON "_prisma_migrations" FROM stepwise_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stepwise_app;

-- The tenant of the current transaction; NULL = platform / self-learner context.
CREATE FUNCTION app_current_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

-- Content: everyone reads platform rows (tenantId NULL); writes stay inside the tenant.
ALTER TABLE "step_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rubrics" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rubric_versions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY content_read ON "step_versions" FOR SELECT USING ("tenantId" IS NULL OR "tenantId" = app_current_tenant());
CREATE POLICY content_write ON "step_versions" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY content_read ON "rubrics" FOR SELECT USING ("tenantId" IS NULL OR "tenantId" = app_current_tenant());
CREATE POLICY content_write ON "rubrics" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY content_read ON "rubric_versions" FOR SELECT USING ("tenantId" IS NULL OR "tenantId" = app_current_tenant());
CREATE POLICY content_write ON "rubric_versions" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());

-- Learner data and logs: only the current tenant's rows (NULL context sees only NULL-tenant rows).
ALTER TABLE "step_submissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "submission_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "decisions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "submission_check_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_calls" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_only ON "step_submissions" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY tenant_only ON "submission_attempts" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY tenant_only ON "decisions" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY tenant_only ON "submission_check_runs" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY tenant_only ON "ai_calls" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY tenant_only ON "audit_logs" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());

-- ── tenantId always matches the parent row (filled in when omitted) ──
-- SECURITY DEFINER: the lookup must see the parent even when RLS hides it from the caller.

CREATE FUNCTION app_match_tenant(given uuid, expected uuid, what text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF given IS NULL THEN RETURN expected; END IF;
  IF given IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'tenantId % does not match the % tenant %', given, what, coalesce(expected::text, 'NULL (platform)')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN given;
END $$;

CREATE FUNCTION trg_step_versions_tenant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t uuid;
BEGIN
  SELECT tr."institutionId" INTO t
    FROM steps s JOIN projects p ON p.id = s."projectId" JOIN tracks tr ON tr.id = p."trackId"
   WHERE s.id = NEW."stepId";
  NEW."tenantId" := app_match_tenant(NEW."tenantId", t, 'step''s track');
  RETURN NEW;
END $$;
CREATE TRIGGER step_versions_tenant BEFORE INSERT OR UPDATE OF "tenantId", "stepId" ON "step_versions"
  FOR EACH ROW EXECUTE FUNCTION trg_step_versions_tenant();

CREATE FUNCTION trg_rubrics_tenant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t uuid;
BEGIN
  SELECT "institutionId" INTO t FROM tracks WHERE id = NEW."trackId";
  NEW."tenantId" := app_match_tenant(NEW."tenantId", t, 'track');
  RETURN NEW;
END $$;
CREATE TRIGGER rubrics_tenant BEFORE INSERT OR UPDATE OF "tenantId", "trackId" ON "rubrics"
  FOR EACH ROW EXECUTE FUNCTION trg_rubrics_tenant();

CREATE FUNCTION trg_rubric_versions_tenant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t uuid;
BEGIN
  SELECT "tenantId" INTO t FROM rubrics WHERE id = NEW."rubricId";
  NEW."tenantId" := app_match_tenant(NEW."tenantId", t, 'rubric');
  RETURN NEW;
END $$;
CREATE TRIGGER rubric_versions_tenant BEFORE INSERT OR UPDATE OF "tenantId", "rubricId" ON "rubric_versions"
  FOR EACH ROW EXECUTE FUNCTION trg_rubric_versions_tenant();

-- A submission belongs to the tenant the learner works in (a class's institution, or NULL for a
-- self-learner). Its content may be the tenant's own or from the platform catalog.
CREATE FUNCTION trg_step_submissions_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sv_tenant uuid; sv_published timestamptz; rv_tenant uuid; rv_found boolean;
BEGIN
  SELECT "tenantId", "publishedAt" INTO sv_tenant, sv_published FROM step_versions WHERE id = NEW."stepVersionId";
  IF sv_published IS NULL THEN
    RAISE EXCEPTION 'step version % is not published', NEW."stepVersionId" USING ERRCODE = 'check_violation';
  END IF;
  IF sv_tenant IS NOT NULL AND sv_tenant IS DISTINCT FROM NEW."tenantId" THEN
    RAISE EXCEPTION 'step version belongs to another tenant' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."rubricVersionId" IS NOT NULL THEN
    SELECT true, "tenantId" INTO rv_found, rv_tenant FROM rubric_versions WHERE id = NEW."rubricVersionId";
    IF rv_found AND rv_tenant IS NOT NULL AND rv_tenant IS DISTINCT FROM NEW."tenantId" THEN
      RAISE EXCEPTION 'rubric version belongs to another tenant' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."tenantId" IS DISTINCT FROM OLD."tenantId" OR NEW."learnerId" <> OLD."learnerId"
      OR NEW."stepVersionId" <> OLD."stepVersionId" OR NEW."rubricVersionId" IS DISTINCT FROM OLD."rubricVersionId") THEN
    RAISE EXCEPTION 'a submission''s tenant, learner and pinned versions cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER step_submissions_check BEFORE INSERT OR UPDATE ON "step_submissions"
  FOR EACH ROW EXECUTE FUNCTION trg_step_submissions_check();

-- Pinning a rubric version locks it.
CREATE FUNCTION trg_step_submissions_lock_rubric() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW."rubricVersionId" IS NOT NULL THEN
    UPDATE rubric_versions SET "lockedAt" = now() WHERE id = NEW."rubricVersionId" AND "lockedAt" IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER step_submissions_lock_rubric AFTER INSERT ON "step_submissions"
  FOR EACH ROW EXECUTE FUNCTION trg_step_submissions_lock_rubric();

-- Attempts, decisions and check runs take the submission's tenant.
CREATE FUNCTION trg_submission_child_tenant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t uuid;
BEGIN
  SELECT "tenantId" INTO t FROM step_submissions WHERE id = NEW."submissionId";
  NEW."tenantId" := app_match_tenant(NEW."tenantId", t, 'submission''s');
  RETURN NEW;
END $$;
CREATE TRIGGER submission_attempts_tenant BEFORE INSERT ON "submission_attempts"
  FOR EACH ROW EXECUTE FUNCTION trg_submission_child_tenant();
CREATE TRIGGER decisions_tenant BEFORE INSERT ON "decisions"
  FOR EACH ROW EXECUTE FUNCTION trg_submission_child_tenant();
CREATE TRIGGER submission_check_runs_tenant BEFORE INSERT OR UPDATE OF "tenantId", "submissionId" ON "submission_check_runs"
  FOR EACH ROW EXECUTE FUNCTION trg_submission_child_tenant();

-- ── Immutability ──
-- Deleting personal data on account deletion sets app.erasure = 'on' for that transaction.

CREATE FUNCTION app_erasure() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.erasure', true), '') = 'on' $$;

CREATE FUNCTION trg_step_versions_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."publishedAt" IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' OR NEW."definition" IS DISTINCT FROM OLD."definition" OR NEW."version" <> OLD."version"
     OR NEW."stepId" <> OLD."stepId" OR NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt"
     OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById" THEN
    RAISE EXCEPTION 'published step version % is immutable; create a new version', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER step_versions_immutable BEFORE UPDATE OR DELETE ON "step_versions"
  FOR EACH ROW EXECUTE FUNCTION trg_step_versions_immutable();

CREATE FUNCTION trg_rubric_versions_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."lockedAt" IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' OR NEW."definition" IS DISTINCT FROM OLD."definition" OR NEW."version" <> OLD."version"
     OR NEW."rubricId" <> OLD."rubricId" OR NEW."lockedAt" IS DISTINCT FROM OLD."lockedAt" THEN
    RAISE EXCEPTION 'rubric version % is locked by submissions; create a new version', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rubric_versions_immutable BEFORE UPDATE OR DELETE ON "rubric_versions"
  FOR EACH ROW EXECUTE FUNCTION trg_rubric_versions_immutable();

-- Decisions are append-only.
CREATE FUNCTION trg_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND app_erasure() THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER decisions_append_only BEFORE UPDATE OR DELETE ON "decisions"
  FOR EACH ROW EXECUTE FUNCTION trg_append_only();

-- Attempts are never overwritten: only their state may change.
CREATE FUNCTION trg_submission_attempts_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF app_erasure() THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'submission attempts are never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."snapshot" IS DISTINCT FROM OLD."snapshot" OR NEW."attemptNo" <> OLD."attemptNo"
     OR NEW."submissionId" <> OLD."submissionId" OR NEW."tenantId" IS DISTINCT FROM OLD."tenantId" THEN
    RAISE EXCEPTION 'submission attempts are never overwritten; add a new attempt' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER submission_attempts_immutable BEFORE UPDATE OR DELETE ON "submission_attempts"
  FOR EACH ROW EXECUTE FUNCTION trg_submission_attempts_immutable();

-- A step's current version must be a published version of that step.
CREATE FUNCTION trg_steps_current_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW."currentPublishedVersionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM step_versions
     WHERE id = NEW."currentPublishedVersionId" AND "stepId" = NEW.id AND "publishedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'current version must be a published version of this step' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER steps_current_version BEFORE INSERT OR UPDATE OF "currentPublishedVersionId" ON "steps"
  FOR EACH ROW EXECUTE FUNCTION trg_steps_current_version();
