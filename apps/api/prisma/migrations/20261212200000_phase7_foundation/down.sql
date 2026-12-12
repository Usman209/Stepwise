-- Reverts 20261212200000_phase7_foundation. Run with psql against the target database, e.g.:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f down.sql
-- The role stepwise_app is cluster-wide and may be used by other databases, so it is kept;
-- only its privileges in this database are removed.

DROP TRIGGER IF EXISTS steps_current_version ON "steps";
DROP FUNCTION IF EXISTS trg_steps_current_version();

ALTER TABLE "steps" DROP CONSTRAINT IF EXISTS "steps_currentPublishedVersionId_fkey";

DROP TABLE IF EXISTS "ai_calls";
DROP TABLE IF EXISTS "submission_check_runs";
DROP TABLE IF EXISTS "decisions";
DROP TABLE IF EXISTS "submission_attempts";
DROP TABLE IF EXISTS "step_submissions";
DROP TABLE IF EXISTS "rubric_versions";
DROP TABLE IF EXISTS "rubrics";
DROP TABLE IF EXISTS "step_versions";

DROP FUNCTION IF EXISTS trg_submission_attempts_immutable();
DROP FUNCTION IF EXISTS trg_append_only();
DROP FUNCTION IF EXISTS trg_rubric_versions_immutable();
DROP FUNCTION IF EXISTS trg_step_versions_immutable();
DROP FUNCTION IF EXISTS app_erasure();
DROP FUNCTION IF EXISTS trg_submission_child_tenant();
DROP FUNCTION IF EXISTS trg_step_submissions_lock_rubric();
DROP FUNCTION IF EXISTS trg_step_submissions_check();
DROP FUNCTION IF EXISTS trg_rubric_versions_tenant();
DROP FUNCTION IF EXISTS trg_rubrics_tenant();
DROP FUNCTION IF EXISTS trg_step_versions_tenant();
DROP FUNCTION IF EXISTS app_match_tenant(uuid, uuid, text);

DROP POLICY IF EXISTS tenant_only ON "audit_logs";
ALTER TABLE "audit_logs" DISABLE ROW LEVEL SECURITY;
DROP FUNCTION IF EXISTS app_current_tenant();

DROP INDEX IF EXISTS "steps_currentPublishedVersionId_key";
ALTER TABLE "steps" DROP COLUMN IF EXISTS "currentPublishedVersionId";

ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_tenantId_fkey";
DROP INDEX IF EXISTS "audit_logs_tenantId_createdAt_idx";
ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "tenantId", DROP COLUMN IF EXISTS "before", DROP COLUMN IF EXISTS "after";

ALTER TABLE "institutions" DROP COLUMN IF EXISTS "aiPolicy",
  DROP COLUMN IF EXISTS "aiAutoPassAllowed",
  DROP COLUMN IF EXISTS "storageQuotaBytes";

DROP TYPE IF EXISTS "CheckOutcome";
DROP TYPE IF EXISTS "DeciderKind";
DROP TYPE IF EXISTS "SubmissionState";

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM stepwise_app;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM stepwise_app;
REVOKE USAGE ON SCHEMA public FROM stepwise_app;

-- Let `prisma migrate deploy` apply the migration again.
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261212200000_phase7_foundation';
