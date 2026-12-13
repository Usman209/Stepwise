import { HttpStatus, Injectable } from '@nestjs/common';
import { BankQuestion, QuestionPoolTitle } from '@stepwise/schema';
import type { z } from 'zod';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { AuditService } from '../audit/audit.service';
import { ContentAccessService } from '../content/content-access.service';
import { canEdit } from '../content/content-policy';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { TenantTx } from '../prisma/tenant';

type L = { en: string; ur?: string };

export interface PoolSummary {
  id: string;
  institutionId: string | null;
  title: L;
  questionCount: number;
  updatedAt: string;
}

export interface PoolDetail extends PoolSummary {
  questions: { id: string; question: BankQuestion; updatedAt: string }[];
}

/** The most pools one scope lists, and questions one pool holds. */
const MAX_POOLS = 200;
export const MAX_POOL_QUESTIONS = 500;

/**
 * Question bank (7a.3): pools of reusable quiz questions per institution (or the platform).
 * Only content editors of the pool's scope can see or change a pool: questions carry answer keys.
 * Rows are read and written under row-level security for the pool's tenant.
 */
@Injectable()
export class QuestionBankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly audit: AuditService,
  ) {}

  async list(institutionId: string | null, user: AuthUser): Promise<PoolSummary[]> {
    await this.requireEditor(institutionId, user);
    return this.prisma.withTenant(institutionId, async (tx) => {
      const rows = await tx.questionPool.findMany({
        where: { tenantId: institutionId },
        orderBy: { createdAt: 'asc' },
        take: MAX_POOLS,
        select: poolSelect,
      });
      return rows.map(summary);
    });
  }

  /** Pools a step of this scope can draw from: its own, plus the platform's. */
  async pickable(tx: TenantTx, institutionId: string | null): Promise<PoolSummary[]> {
    const rows = await tx.questionPool.findMany({
      where: { OR: [{ tenantId: institutionId }, { tenantId: null }] },
      orderBy: [{ tenantId: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take: MAX_POOLS,
      select: poolSelect,
    });
    return rows.map(summary);
  }

  async create(input: { institutionId: string | null; title: unknown }, user: AuthUser) {
    await this.requireEditor(input.institutionId, user);
    const title = parseOr400(QuestionPoolTitle, input.title, 'title');
    const pool = await this.prisma.withTenant(input.institutionId, async (tx) => {
      const created = await tx.questionPool.create({
        data: { tenantId: input.institutionId, title, createdById: user.id },
        select: { id: true },
      });
      await this.log(tx, user, 'question_pool.created', created.id, input.institutionId);
      return created;
    });
    return this.get(pool.id, user);
  }

  async get(poolId: string, user: AuthUser): Promise<PoolDetail> {
    const tenantId = await this.tenantOfPool(poolId, user);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const pool = await tx.questionPool.findUnique({ where: { id: poolId }, select: poolSelect });
      if (!pool) throw AppException.notFound();
      const questions = await tx.poolQuestion.findMany({
        where: { poolId },
        orderBy: { createdAt: 'asc' },
        take: MAX_POOL_QUESTIONS,
        select: { id: true, definition: true, updatedAt: true },
      });
      return {
        ...summary(pool),
        questions: questions.map((q) => ({
          id: q.id,
          question: q.definition as unknown as BankQuestion,
          updatedAt: q.updatedAt.toISOString(),
        })),
      };
    });
  }

  async rename(poolId: string, title: unknown, user: AuthUser) {
    const tenantId = await this.tenantOfPool(poolId, user);
    const parsed = parseOr400(QuestionPoolTitle, title, 'title');
    await this.prisma.withTenant(tenantId, async (tx) => {
      await tx.questionPool.update({ where: { id: poolId }, data: { title: parsed } });
      await this.log(tx, user, 'question_pool.renamed', poolId, tenantId);
    });
    return this.get(poolId, user);
  }

  /** Only an empty pool can be deleted, so no step is left drawing from a pool that vanished with its questions. */
  async remove(poolId: string, user: AuthUser): Promise<void> {
    const tenantId = await this.tenantOfPool(poolId, user);
    await this.prisma.withTenant(tenantId, async (tx) => {
      await lockPool(tx, poolId);
      if (await tx.poolQuestion.count({ where: { poolId } }))
        throw new AppException('POOL_NOT_EMPTY', HttpStatus.CONFLICT);
      await tx.questionPool.delete({ where: { id: poolId } });
      await this.log(tx, user, 'question_pool.deleted', poolId, tenantId);
    });
  }

  async addQuestion(poolId: string, question: unknown, user: AuthUser) {
    const tenantId = await this.tenantOfPool(poolId, user);
    const parsed = parseOr400(BankQuestion, question, 'question');
    const id = await this.prisma.withTenant(tenantId, async (tx) => {
      await lockPool(tx, poolId);
      if ((await tx.poolQuestion.count({ where: { poolId } })) >= MAX_POOL_QUESTIONS)
        throw new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, [
          { field: 'question', issues: [`A pool holds at most ${MAX_POOL_QUESTIONS} questions`] },
        ]);
      const created = await tx.poolQuestion.create({
        data: { poolId, definition: json(parsed), createdById: user.id },
        select: { id: true },
      });
      await tx.questionPool.update({ where: { id: poolId }, data: { updatedAt: new Date() } });
      await this.log(tx, user, 'question_pool.question_added', poolId, tenantId, created.id);
      return created.id;
    });
    return { id, pool: await this.get(poolId, user) };
  }

  /** Past submissions keep the copy they were served (7c.5), so editing a question is safe. */
  async updateQuestion(poolId: string, questionId: string, question: unknown, user: AuthUser) {
    const tenantId = await this.tenantOfPool(poolId, user);
    const parsed = parseOr400(BankQuestion, question, 'question');
    await this.prisma.withTenant(tenantId, async (tx) => {
      const { count } = await tx.poolQuestion.updateMany({
        where: { id: questionId, poolId },
        data: { definition: json(parsed) },
      });
      if (!count) throw AppException.notFound();
      await tx.questionPool.update({ where: { id: poolId }, data: { updatedAt: new Date() } });
      await this.log(tx, user, 'question_pool.question_updated', poolId, tenantId, questionId);
    });
    return this.get(poolId, user);
  }

  async removeQuestion(poolId: string, questionId: string, user: AuthUser) {
    const tenantId = await this.tenantOfPool(poolId, user);
    await this.prisma.withTenant(tenantId, async (tx) => {
      await lockPool(tx, poolId);
      const left = (await tx.poolQuestion.count({ where: { poolId } })) - 1;
      if (left < (await this.largestPublishedDraw(poolId)))
        throw new AppException('POOL_IN_USE', HttpStatus.CONFLICT);
      const { count } = await tx.poolQuestion.deleteMany({ where: { id: questionId, poolId } });
      if (!count) throw AppException.notFound();
      await tx.questionPool.update({ where: { id: poolId }, data: { updatedAt: new Date() } });
      await this.log(tx, user, 'question_pool.question_removed', poolId, tenantId, questionId);
    });
    return this.get(poolId, user);
  }

  /**
   * The most questions any live step draws from this pool. Read without tenant restriction:
   * platform pools serve every institution's steps.
   */
  private async largestPublishedDraw(poolId: string): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ n: number | null }[]>`
      SELECT max((h->'fromBank'->>'count')::int) AS n
        FROM steps s
        JOIN step_versions v ON v.id = s."currentPublishedVersionId"
        CROSS JOIN LATERAL jsonb_array_elements(v.definition->'handIn') h
       WHERE h->'fromBank'->>'poolId' = ${poolId}`;
    return rows[0]?.n ?? 0;
  }

  /**
   * Editors of the scope only. Members who may not edit get 403; anyone else 404, so pool ids of
   * other institutions are not confirmed to exist.
   */
  private async requireEditor(institutionId: string | null, user: AuthUser) {
    const roles = await this.access.rolesIn(user.id, institutionId);
    if (canEdit({ roles, isPlatformAdmin: user.isPlatformAdmin }, institutionId !== null)) return;
    throw roles.length || institutionId === null
      ? AppException.forbidden()
      : AppException.notFound();
  }

  /** The pool's tenant, after checking the caller may edit it (404 for pools of other tenants). */
  private async tenantOfPool(poolId: string, user: AuthUser): Promise<string | null> {
    const pool = await this.prisma.questionPool.findUnique({
      where: { id: poolId },
      select: { tenantId: true },
    });
    if (!pool) throw AppException.notFound();
    await this.requireEditor(pool.tenantId, user);
    return pool.tenantId;
  }

  private log(
    tx: TenantTx,
    user: AuthUser,
    action: string,
    poolId: string,
    tenantId: string | null,
    questionId?: string,
  ) {
    return this.audit.log(
      {
        actorId: user.id,
        action,
        subjectType: 'question_pool',
        subjectId: poolId,
        tenantId,
        meta: questionId ? { questionId } : undefined,
      },
      tx,
    );
  }
}

const poolSelect = {
  id: true,
  tenantId: true,
  title: true,
  updatedAt: true,
  _count: { select: { questions: true } },
} as const;

function summary(p: {
  id: string;
  tenantId: string | null;
  title: unknown;
  updatedAt: Date;
  _count: { questions: number };
}): PoolSummary {
  return {
    id: p.id,
    institutionId: p.tenantId,
    title: p.title as L,
    questionCount: p._count.questions,
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** Serializes concurrent changes to one pool (question count limit, delete-if-empty). */
async function lockPool(tx: TenantTx, poolId: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM question_pools WHERE id = ${poolId}::uuid FOR UPDATE`;
  if (!rows.length) throw AppException.notFound();
}

function parseOr400<T extends z.ZodType>(schema: T, value: unknown, field: string): z.output<T> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new AppException(
    'VALIDATION_FAILED',
    HttpStatus.BAD_REQUEST,
    r.error.issues.map((i) => ({
      field: [field, ...i.path.map(String)].join('.'),
      issues: [i.message],
    })),
  );
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
