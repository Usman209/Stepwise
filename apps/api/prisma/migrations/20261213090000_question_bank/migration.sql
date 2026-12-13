-- CreateTable
CREATE TABLE "question_pools" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "title" JSONB NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "question_pools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pool_questions" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "poolId" UUID NOT NULL,
    "definition" JSONB NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pool_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "question_pools_tenantId_idx" ON "question_pools"("tenantId");

-- CreateIndex
CREATE INDEX "pool_questions_poolId_idx" ON "pool_questions"("poolId");

-- CreateIndex
CREATE INDEX "pool_questions_tenantId_idx" ON "pool_questions"("tenantId");

-- AddForeignKey
ALTER TABLE "question_pools" ADD CONSTRAINT "question_pools_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_pools" ADD CONSTRAINT "question_pools_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pool_questions" ADD CONSTRAINT "pool_questions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pool_questions" ADD CONSTRAINT "pool_questions_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "question_pools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pool_questions" ADD CONSTRAINT "pool_questions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Tenant isolation (same rules as rubrics) ──
GRANT SELECT, INSERT, UPDATE, DELETE ON "question_pools", "pool_questions" TO stepwise_app;

-- Everyone reads platform pools (tenantId NULL) and their own tenant's; writes stay inside the tenant.
-- Pools hold answer keys: the API only serves them to editors (RLS isolates tenants, it does not hide keys).
ALTER TABLE "question_pools" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_questions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY content_read ON "question_pools" FOR SELECT USING ("tenantId" IS NULL OR "tenantId" = app_current_tenant());
CREATE POLICY content_write ON "question_pools" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());
CREATE POLICY content_read ON "pool_questions" FOR SELECT USING ("tenantId" IS NULL OR "tenantId" = app_current_tenant());
CREATE POLICY content_write ON "pool_questions" FOR ALL USING ("tenantId" IS NOT DISTINCT FROM app_current_tenant()) WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_current_tenant());

-- A question's tenant is always its pool's (filled in when omitted).
CREATE FUNCTION trg_pool_questions_tenant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t uuid;
BEGIN
  SELECT "tenantId" INTO t FROM question_pools WHERE id = NEW."poolId";
  NEW."tenantId" := app_match_tenant(NEW."tenantId", t, 'pool');
  RETURN NEW;
END $$;
CREATE TRIGGER pool_questions_tenant BEFORE INSERT OR UPDATE OF "tenantId", "poolId" ON "pool_questions"
  FOR EACH ROW EXECUTE FUNCTION trg_pool_questions_tenant();

-- A pool never changes tenant.
CREATE FUNCTION trg_question_pools_tenant_fixed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId" THEN
    RAISE EXCEPTION 'a question pool cannot change tenant' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER question_pools_tenant_fixed BEFORE UPDATE OF "tenantId" ON "question_pools"
  FOR EACH ROW EXECUTE FUNCTION trg_question_pools_tenant_fixed();
