import type { PrismaClient } from '../generated/prisma/client';

/** The transaction client handed to withTenant callbacks. */
export type TenantTx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/** Database role that row-level security applies to (created by the phase7_foundation migration). */
export const TENANT_ROLE = 'stepwise_app';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in one transaction that can only see and write rows of `tenantId`
 * (null = platform / self-learner context: only rows without a tenant).
 *
 * It switches to the RLS-restricted role for the transaction and sets app.tenant_id, so every
 * query inside, raw SQL included, is filtered by the database, not by the caller's WHERE clauses.
 * Content tables also expose platform rows (tenantId NULL) read-only.
 */
export async function withTenant<T>(
  prisma: Pick<PrismaClient, '$transaction'>,
  tenantId: string | null,
  fn: (tx: TenantTx) => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  if (tenantId !== null && !UUID_RE.test(tenantId)) {
    throw new Error('withTenant: tenantId must be a UUID or null');
  }
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${TENANT_ROLE}`);
      await tx.$queryRaw`SELECT set_config('app.tenant_id', ${tenantId ?? ''}, true)`;
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 10_000 },
  );
}
