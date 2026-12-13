-- Reverts 20261213090000_question_bank. Run with psql against the target database, e.g.:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f down.sql
-- Steps that draw from a pool keep their `fromBank` setting in their definition; with the pools
-- gone the studio reports "Pick a question pool" for them.

DROP TABLE IF EXISTS "pool_questions";
DROP TABLE IF EXISTS "question_pools";
DROP FUNCTION IF EXISTS trg_pool_questions_tenant();
DROP FUNCTION IF EXISTS trg_question_pools_tenant_fixed();

-- Let `prisma migrate deploy` apply the migration again.
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261213090000_question_bank';
