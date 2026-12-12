import { randomUUID } from 'node:crypto';
import { createTestApp, resetDb } from './utils';
import type { PrismaService } from '../src/prisma/prisma.service';
import { withTenant } from '../src/prisma/tenant';

/*
 * Phase 7.0.3 acceptance: tenant isolation by row-level security, and the database rules that keep
 * versions pinned and decisions append-only. Data is set up as the table owner; every assertion
 * about isolation runs inside withTenant (the RLS-restricted role).
 */

type Ids = Record<string, string>;
const ids: Ids = {};

async function makeTrack(prisma: PrismaService, institutionId: string | null, createdById: string) {
  const id = randomUUID();
  const track = await prisma.track.create({
    data: {
      id,
      lineageId: id,
      institutionId,
      title: { en: 'Track' },
      summary: { en: 'Summary' },
      subject: 'devops',
      level: 'beginner',
      languages: ['en'],
      createdById,
      projects: { create: { position: 1, title: { en: 'P' }, goal: { en: 'G' } } },
    },
    include: { projects: true },
  });
  const step = await prisma.step.create({
    data: {
      projectId: track.projects[0].id,
      position: 1,
      title: { en: 'S' },
      task: { en: 'T' },
      why: { en: 'W' },
      toolLevel: 'L1',
      checkType: 'quiz',
      checkConfig: {},
    },
  });
  return { trackId: track.id, stepId: step.id };
}

describe('Tenant isolation and integrity (7.0.3)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let prisma: PrismaService;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.prisma;
    await resetDb(prisma);

    const user = (name: string) =>
      prisma.user.create({ data: { email: `${name}@test.local`, displayName: name } });
    const [author, learnerA, learnerB] = await Promise.all([
      user('author'),
      user('la'),
      user('lb'),
    ]);
    Object.assign(ids, { author: author.id, learnerA: learnerA.id, learnerB: learnerB.id });

    const a = await prisma.institution.create({ data: { name: 'Uni A', slug: 'uni-a' } });
    const b = await prisma.institution.create({ data: { name: 'Uni B', slug: 'uni-b' } });
    Object.assign(ids, { A: a.id, B: b.id });

    const platform = await makeTrack(prisma, null, author.id);
    const own = await makeTrack(prisma, a.id, author.id);
    Object.assign(ids, { platformStep: platform.stepId, aStep: own.stepId, aTrack: own.trackId });

    const published = { definition: { v: 1 }, publishedAt: new Date(), publishedById: author.id };
    // tenantId is filled in from the step's track by a trigger.
    const svP = await prisma.stepVersion.create({
      data: { stepId: platform.stepId, version: 1, ...published },
    });
    const svA = await prisma.stepVersion.create({
      data: { stepId: own.stepId, version: 1, ...published },
    });
    const svDraft = await prisma.stepVersion.create({
      data: { stepId: own.stepId, version: 2, definition: { v: 2 } },
    });
    expect(svP.tenantId).toBeNull();
    expect(svA.tenantId).toBe(a.id);
    Object.assign(ids, { svP: svP.id, svA: svA.id, svDraft: svDraft.id });

    const rubric = await prisma.rubric.create({ data: { trackId: own.trackId } });
    const rv = await prisma.rubricVersion.create({
      data: { rubricId: rubric.id, version: 1, definition: { c: 1 } },
    });
    expect(rv.tenantId).toBe(a.id);
    ids.rvA = rv.id;

    // Submissions are created inside their tenant, as the API will.
    const subA = await withTenant(prisma, a.id, (tx) =>
      tx.stepSubmission.create({
        data: {
          tenantId: a.id,
          learnerId: learnerA.id,
          stepVersionId: svA.id,
          rubricVersionId: rv.id,
        },
      }),
    );
    // A class in tenant B working on a platform-catalog step.
    const subB = await withTenant(prisma, b.id, (tx) =>
      tx.stepSubmission.create({
        data: { tenantId: b.id, learnerId: learnerB.id, stepVersionId: svP.id },
      }),
    );
    // A self-learner (no tenant) on the same platform step.
    const subSelf = await withTenant(prisma, null, (tx) =>
      tx.stepSubmission.create({ data: { learnerId: learnerA.id, stepVersionId: svP.id } }),
    );
    Object.assign(ids, { subA: subA.id, subB: subB.id, subSelf: subSelf.id });

    for (const [tenant, sub] of [
      [a.id, subA.id],
      [b.id, subB.id],
    ] as const) {
      await withTenant(prisma, tenant, async (tx) => {
        await tx.submissionAttempt.create({
          data: { submissionId: sub, attemptNo: 1, snapshot: { items: [] }, state: 'submitted' },
        });
        await tx.decision.create({
          data: {
            submissionId: sub,
            attemptNo: 1,
            fromState: 'in_progress',
            toState: 'submitted',
            decidedByKind: 'learner',
            reason: 'handed in',
          },
        });
      });
    }
  });

  afterAll(() => ctx.app.close());

  describe('row-level security', () => {
    it('tenant A sees only its own submissions, attempts and decisions', async () => {
      const seen = await withTenant(prisma, ids.A, async (tx) => ({
        submissions: await tx.stepSubmission.findMany({ select: { id: true } }),
        attempts: await tx.submissionAttempt.count(),
        decisions: await tx.decision.findMany({ select: { submissionId: true, tenantId: true } }),
      }));
      expect(seen.submissions.map((s) => s.id)).toEqual([ids.subA]);
      expect(seen.attempts).toBe(1);
      expect(seen.decisions).toEqual([{ submissionId: ids.subA, tenantId: ids.A }]);
    });

    it("tenant A cannot read tenant B's rows even via raw SQL", async () => {
      const rows = await withTenant(prisma, ids.A, async (tx) => ({
        all: await tx.$queryRaw<{ id: string }[]>`SELECT id FROM step_submissions`,
        targeted: await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM step_submissions WHERE "tenantId" = ${ids.B}::uuid`,
        byId: await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM step_submissions WHERE id = ${ids.subB}::uuid`,
        decisions: await tx.$queryRaw<
          { n: bigint }[]
        >`SELECT count(*) AS n FROM decisions WHERE "tenantId" = ${ids.B}::uuid`,
      }));
      expect(rows.all.map((r) => r.id)).toEqual([ids.subA]);
      expect(rows.targeted).toEqual([]);
      expect(rows.byId).toEqual([]);
      expect(Number(rows.decisions[0].n)).toBe(0);
    });

    it('tenant B and the self-learner context are isolated the same way', async () => {
      const b = await withTenant(prisma, ids.B, (tx) =>
        tx.stepSubmission.findMany({ select: { id: true } }),
      );
      const self = await withTenant(prisma, null, (tx) =>
        tx.stepSubmission.findMany({ select: { id: true } }),
      );
      expect(b.map((s) => s.id)).toEqual([ids.subB]);
      expect(self.map((s) => s.id)).toEqual([ids.subSelf]);
    });

    it("tenant A cannot change or delete tenant B's rows", async () => {
      const result = await withTenant(prisma, ids.A, async (tx) => ({
        updated: await tx.stepSubmission.updateMany({
          where: { id: ids.subB },
          data: { state: 'passed' },
        }),
        deleted: await tx.stepSubmission.deleteMany({ where: { id: ids.subB } }),
      }));
      expect(result).toEqual({ updated: { count: 0 }, deleted: { count: 0 } });
      const still = await prisma.stepSubmission.findUniqueOrThrow({ where: { id: ids.subB } });
      expect(still.state).toBe('in_progress');
    });

    it('rejects writing a row for another tenant', async () => {
      await expect(
        withTenant(prisma, ids.A, (tx) =>
          tx.stepSubmission.create({
            data: { tenantId: ids.B, learnerId: ids.learnerB, stepVersionId: ids.svP },
          }),
        ),
      ).rejects.toThrow(/row-level security/);
      await expect(
        withTenant(prisma, ids.A, (tx) =>
          tx.decision.create({
            data: {
              submissionId: ids.subB,
              fromState: 'submitted',
              toState: 'passed',
              decidedByKind: 'teacher',
              reason: 'x',
            },
          }),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it("rejects a submission in tenant B against tenant A's content", async () => {
      await expect(
        withTenant(prisma, ids.B, (tx) =>
          tx.stepSubmission.create({
            data: { tenantId: ids.B, learnerId: ids.learnerB, stepVersionId: ids.svA },
          }),
        ),
      ).rejects.toThrow(/another tenant/);
    });

    it('content: platform rows are readable by every tenant, tenant rows only by their tenant', async () => {
      const visible = (tenant: string | null) =>
        withTenant(prisma, tenant, (tx) =>
          tx.stepVersion.findMany({ select: { id: true }, orderBy: { createdAt: 'asc' } }),
        );
      expect((await visible(ids.A)).map((v) => v.id)).toEqual([ids.svP, ids.svA, ids.svDraft]);
      expect((await visible(ids.B)).map((v) => v.id)).toEqual([ids.svP]);
      expect((await visible(null)).map((v) => v.id)).toEqual([ids.svP]);
    });

    it('a tenant cannot modify platform content', async () => {
      const result = await withTenant(prisma, ids.B, (tx) =>
        tx.stepVersion.updateMany({
          where: { id: ids.svP },
          data: { definition: { hacked: true } },
        }),
      );
      expect(result.count).toBe(0);
    });

    it('refuses a malformed tenant id', async () => {
      await expect(withTenant(prisma, "x' OR 1=1 --", async () => 1)).rejects.toThrow(
        /must be a UUID/,
      );
    });
  });

  describe('integrity rules', () => {
    it('fills tenantId on child rows and refuses a mismatched one', async () => {
      await expect(
        prisma.stepVersion.create({
          data: { stepId: ids.aStep, version: 9, tenantId: ids.B, definition: {} },
        }),
      ).rejects.toThrow(/does not match/);
    });

    it('published step versions are immutable; drafts are not', async () => {
      await expect(
        prisma.stepVersion.update({
          where: { id: ids.svA },
          data: { definition: { v: 'changed' } },
        }),
      ).rejects.toThrow(/immutable/);
      await expect(prisma.stepVersion.delete({ where: { id: ids.svA } })).rejects.toThrow(
        /immutable/,
      );
      await expect(
        prisma.stepVersion.update({ where: { id: ids.svDraft }, data: { definition: { v: 3 } } }),
      ).resolves.toBeTruthy();
    });

    it('submissions only pin published step versions', async () => {
      await expect(
        withTenant(prisma, ids.A, (tx) =>
          tx.stepSubmission.create({
            data: { tenantId: ids.A, learnerId: ids.learnerB, stepVersionId: ids.svDraft },
          }),
        ),
      ).rejects.toThrow(/not published/);
    });

    it('a submission locks its rubric version', async () => {
      const rv = await prisma.rubricVersion.findUniqueOrThrow({ where: { id: ids.rvA } });
      expect(rv.lockedAt).toBeInstanceOf(Date);
      await expect(
        prisma.rubricVersion.update({ where: { id: ids.rvA }, data: { definition: { c: 2 } } }),
      ).rejects.toThrow(/locked/);
    });

    it("a submission's pinned versions cannot change", async () => {
      await expect(
        prisma.stepSubmission.update({ where: { id: ids.subB }, data: { stepVersionId: ids.svA } }),
      ).rejects.toThrow(/cannot change/);
      await expect(
        prisma.stepSubmission.update({ where: { id: ids.subB }, data: { state: 'submitted' } }),
      ).resolves.toMatchObject({ state: 'submitted' });
    });

    it('decisions are append-only', async () => {
      const d = await prisma.decision.findFirstOrThrow({ where: { submissionId: ids.subA } });
      await expect(
        prisma.decision.update({ where: { id: d.id }, data: { reason: 'edited' } }),
      ).rejects.toThrow(/append-only/);
      await expect(prisma.decision.delete({ where: { id: d.id } })).rejects.toThrow(/append-only/);
    });

    it('attempts are never overwritten, but their state can move on', async () => {
      const at = await prisma.submissionAttempt.findFirstOrThrow({
        where: { submissionId: ids.subA },
      });
      await expect(
        prisma.submissionAttempt.update({
          where: { id: at.id },
          data: { snapshot: { items: ['x'] } },
        }),
      ).rejects.toThrow(/never overwritten/);
      await expect(
        prisma.submissionAttempt.update({ where: { id: at.id }, data: { state: 'evaluating' } }),
      ).resolves.toMatchObject({ state: 'evaluating' });
    });

    it('account erasure may delete decisions and attempts', async () => {
      const deleted = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.erasure', 'on', true)`;
        const decisions = await tx.decision.deleteMany({ where: { submissionId: ids.subB } });
        const attempts = await tx.submissionAttempt.deleteMany({
          where: { submissionId: ids.subB },
        });
        return decisions.count + attempts.count;
      });
      expect(deleted).toBe(2);
    });

    it("a step's current version must be one of its published versions", async () => {
      await expect(
        prisma.step.update({
          where: { id: ids.aStep },
          data: { currentPublishedVersionId: ids.svDraft },
        }),
      ).rejects.toThrow(/published version of this step/);
      await expect(
        prisma.step.update({
          where: { id: ids.aStep },
          data: { currentPublishedVersionId: ids.svP },
        }),
      ).rejects.toThrow(/published version of this step/);
      await expect(
        prisma.step.update({
          where: { id: ids.aStep },
          data: { currentPublishedVersionId: ids.svA },
        }),
      ).resolves.toMatchObject({ currentPublishedVersionId: ids.svA });
    });
  });
});
