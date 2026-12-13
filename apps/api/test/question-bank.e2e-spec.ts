import { randomUUID } from 'node:crypto';
import { parseStep } from '@stepwise/schema';
import type { PrismaService } from '../src/prisma/prisma.service';
import { stepCreateData } from '../src/content/curriculum.service';
import type { CreateStepDto } from '../src/content/dto/content.dto';
import { convertLegacyStep } from '../src/content/legacy-step';
import {
  bearer,
  createPlatformAdmin,
  createTestApp,
  PASSWORD,
  resetDb,
  userWithRoles,
} from './utils';

/*
 * 7a.3 acceptance (API): question pools per institution. Only editors of the pool's scope see
 * questions (they carry answer keys); other tenants cannot tell a pool exists; a quiz draft that
 * draws more questions than its pool holds is reported; a live step's draw is protected.
 */

process.env.AUTH_RATE_LIMIT_PER_MIN = '1000';
const t = (en: string) => ({ en });

const question = (n: number) => ({
  prompt: t(`Question ${n}: which command lists running containers?`),
  options: [
    { id: 'a', label: t('docker ps') },
    { id: 'b', label: t('docker images') },
  ],
  correct: ['a'],
  explanation: t('ps lists containers'),
});

describe('Question bank API (7a.3)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let prisma: PrismaService;
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};
  const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, who: string) =>
    ctx.http()[method](`/api/v1/studio${path}`).set(bearer(tok[who]));

  /** A track in institution A with one quiz step; returns the step id. */
  async function quizStep(status: 'draft' | 'published', poolId: string, count: number) {
    const trackId = randomUUID();
    await prisma.track.create({
      data: {
        id: trackId,
        lineageId: trackId,
        institutionId: id.a,
        title: t('Quizzes'),
        summary: t('Quizzes'),
        subject: 'DevOps',
        level: 'beginner',
        languages: ['en'],
        createdById: id.admin,
        status,
      },
    });
    const project = await prisma.project.create({
      data: { trackId, position: 0, title: t('P'), goal: t('G') },
    });
    const legacy = {
      title: t('Quiz'),
      task: t('Answer'),
      why: t('Because'),
      toolLevel: 'L1',
      checkType: 'url',
      checkConfig: { expectStatus: 200, pathHint: '/' },
    } as unknown as CreateStepDto;
    const step = await prisma.step.create({ data: stepCreateData(legacy, project.id, 0, false) });
    const base = convertLegacyStep(legacy, {
      stepId: step.id,
      trackLevel: 'beginner',
      trackDefaultAiMode: 'hints_only',
    }).definition;
    const definition = parseStep({
      ...base,
      type: 'graded',
      handIn: [
        {
          id: 'quiz',
          type: 'multiple_choice',
          prompt: t('Answer'),
          questions: [],
          fromBank: { poolId, count },
        },
      ],
      checks: [{ handInId: 'quiz', type: 'multiple_choice', passMark: 0.5, answers: [] }],
      passRule: { kind: 'automatic' },
    });
    const v = await prisma.stepVersion.create({
      data: {
        stepId: step.id,
        tenantId: id.a,
        version: 1,
        definition,
        publishedAt: status === 'published' ? new Date() : null,
      },
    });
    if (status === 'published')
      await prisma.step.update({
        where: { id: step.id },
        data: { currentPublishedVersionId: v.id },
      });
    return step.id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.prisma;
    await resetDb(prisma);
    const [a, b] = await Promise.all(
      ['a', 'b'].map((slug) => prisma.institution.create({ data: { name: `Inst ${slug}`, slug } })),
    );
    const admin = await createPlatformAdmin(prisma);
    tok.admin = (
      await ctx.http().post('/api/v1/auth/login').send({ email: admin.email, password: PASSWORD })
    ).body.accessToken as string;
    tok.teacher = await userWithRoles(ctx, 'teacher@a.test', a.id, ['teacher']);
    tok.author = await userWithRoles(ctx, 'author@a.test', a.id, ['author']);
    tok.learner = await userWithRoles(ctx, 'learner@a.test', a.id, ['learner']);
    tok.otherTeacher = await userWithRoles(ctx, 'teacher@b.test', b.id, ['teacher']);
    Object.assign(id, { a: a.id, b: b.id, admin: admin.id });
  });

  afterAll(() => ctx.app.close());

  it('a teacher creates a pool, adds, edits and removes questions; every change is audited', async () => {
    const created = await api('post', '/pools', 'teacher')
      .send({ institutionId: id.a, title: t('Docker basics') })
      .expect(201);
    expect(created.body).toMatchObject({
      institutionId: id.a,
      title: t('Docker basics'),
      questionCount: 0,
      questions: [],
    });
    const poolId = created.body.id as string;

    const added = await api('post', `/pools/${poolId}/questions`, 'teacher')
      .send({ question: question(1) })
      .expect(201);
    const qid = added.body.id as string;
    expect(added.body.pool.questions).toEqual([
      { id: qid, question: { ...question(1), multiSelect: false }, updatedAt: expect.any(String) },
    ]);

    const edited = await api('put', `/pools/${poolId}/questions/${qid}`, 'author')
      .send({ question: { ...question(1), multiSelect: true, correct: ['a', 'b'] } })
      .expect(200);
    expect(edited.body.questions[0].question.correct).toEqual(['a', 'b']);

    await api('patch', `/pools/${poolId}`, 'teacher')
      .send({ title: t('Docker 101') })
      .expect(200);
    const list = await api('get', `/pools?institutionId=${id.a}`, 'teacher').expect(200);
    expect(list.body).toEqual([
      expect.objectContaining({ id: poolId, title: t('Docker 101'), questionCount: 1 }),
    ]);

    await api('delete', `/pools/${poolId}`, 'teacher').expect(409);
    await api('delete', `/pools/${poolId}/questions/${qid}`, 'teacher').expect(200);
    await api('delete', `/pools/${poolId}`, 'teacher').expect(204);
    await api('get', `/pools/${poolId}`, 'teacher').expect(404);

    const actions = await prisma.auditLog.findMany({
      where: { subjectId: poolId },
      orderBy: { createdAt: 'asc' },
      select: { action: true, tenantId: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'question_pool.created',
      'question_pool.question_added',
      'question_pool.question_updated',
      'question_pool.renamed',
      'question_pool.question_removed',
      'question_pool.deleted',
    ]);
    expect(actions.every((a) => a.tenantId === id.a)).toBe(true);
  });

  it('rejects incomplete or inconsistent questions with field paths', async () => {
    const pool = await api('post', '/pools', 'teacher')
      .send({ institutionId: id.a, title: t('Strict') })
      .expect(201);
    const res = await api('post', `/pools/${pool.body.id}/questions`, 'teacher')
      .send({ question: { ...question(1), correct: ['a', 'z'] } })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    const fields = (res.body.error.details as { field: string }[]).map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['question.correct.1', 'question.correct']));
    await api('post', '/pools', 'teacher')
      .send({ institutionId: id.a, title: t('') })
      .expect(400);
  });

  it('only editors of the scope: learners 403, other institutions 404, platform pools admin-only', async () => {
    const pool = await api('post', '/pools', 'teacher')
      .send({ institutionId: id.a, title: t('Private') })
      .expect(201);
    const poolId = pool.body.id as string;
    await api('post', `/pools/${poolId}/questions`, 'teacher').send({ question: question(1) });

    await api('get', `/pools/${poolId}`, 'learner').expect(403);
    await api('get', `/pools?institutionId=${id.a}`, 'learner').expect(403);
    await api('get', `/pools/${poolId}`, 'otherTeacher').expect(404);
    await api('get', `/pools?institutionId=${id.a}`, 'otherTeacher').expect(404);
    await api('post', `/pools/${poolId}/questions`, 'otherTeacher')
      .send({ question: question(2) })
      .expect(404);
    await api('post', '/pools', 'otherTeacher')
      .send({ institutionId: id.a, title: t('Sneaky') })
      .expect(404);
    // The other institution's list does not include A's pools.
    const bList = await api('get', `/pools?institutionId=${id.b}`, 'otherTeacher').expect(200);
    expect(bList.body).toEqual([]);

    await api('post', '/pools', 'teacher')
      .send({ title: t('Platform') })
      .expect(403);
    const platform = await api('post', '/pools', 'admin')
      .send({ title: t('Platform') })
      .expect(201);
    expect(platform.body.institutionId).toBeNull();
    await api('get', `/pools/${platform.body.id}`, 'teacher').expect(403);
  });

  it('row-level security keeps a question in its pool tenant', async () => {
    const pool = await prisma.questionPool.create({ data: { tenantId: id.a, title: t('RLS') } });
    await expect(
      prisma.poolQuestion.create({
        data: { poolId: pool.id, tenantId: id.b, definition: question(1) },
      }),
    ).rejects.toThrow(/does not match the pool tenant/);
    const q = await prisma.poolQuestion.create({
      data: { poolId: pool.id, definition: question(1) },
    });
    expect(q.tenantId).toBe(id.a);
    const seenByB = await prisma.withTenant(id.b, (tx) =>
      tx.poolQuestion.count({ where: { poolId: pool.id } }),
    );
    expect(seenByB).toBe(0);
  });

  it('the step editor lists pickable pools and reports a draw larger than the pool', async () => {
    const own = await api('post', '/pools', 'teacher')
      .send({ institutionId: id.a, title: t('Two questions') })
      .expect(201);
    for (const n of [1, 2])
      await api('post', `/pools/${own.body.id}/questions`, 'teacher').send({
        question: question(n),
      });
    const other = await api('post', '/pools', 'otherTeacher')
      .send({ institutionId: id.b, title: t('B only') })
      .expect(201);

    const tooMany = await quizStep('draft', own.body.id as string, 3);
    const overview = await api('get', `/steps/${tooMany}`, 'teacher').expect(200);
    const poolIds = (overview.body.pools as { id: string }[]).map((p) => p.id);
    expect(poolIds).toContain(own.body.id);
    expect(poolIds).not.toContain(other.body.id);
    expect(overview.body.pools.find((p: { id: string }) => p.id === own.body.id)).toMatchObject({
      questionCount: 2,
    });
    expect(overview.body.latest.issues).toEqual([
      { path: 'handIn.0.fromBank.count', message: 'The pool has only 2 question(s)' },
    ]);

    const foreign = await quizStep('draft', other.body.id as string, 1);
    const res = await api('get', `/steps/${foreign}`, 'teacher').expect(200);
    expect(res.body.latest.issues).toEqual([
      { path: 'handIn.0.fromBank.poolId', message: 'Pick a question pool' },
    ]);

    const fits = await quizStep('draft', own.body.id as string, 2);
    expect((await api('get', `/steps/${fits}`, 'teacher').expect(200)).body.latest.issues).toEqual(
      [],
    );
  });

  it("a live step's draw is protected: questions cannot drop below it", async () => {
    const pool = await api('post', '/pools', 'teacher')
      .send({ institutionId: id.a, title: t('Live') })
      .expect(201);
    const ids: string[] = [];
    for (const n of [1, 2, 3]) {
      const r = await api('post', `/pools/${pool.body.id}/questions`, 'teacher').send({
        question: question(n),
      });
      ids.push(r.body.id as string);
    }
    await quizStep('published', pool.body.id as string, 2);
    await api('delete', `/pools/${pool.body.id}/questions/${ids[0]}`, 'teacher').expect(200);
    const blocked = await api(
      'delete',
      `/pools/${pool.body.id}/questions/${ids[1]}`,
      'teacher',
    ).expect(409);
    expect(blocked.body.error.code).toBe('POOL_IN_USE');
    // Editing is still allowed (learners keep the copy they were served).
    await api('put', `/pools/${pool.body.id}/questions/${ids[1]}`, 'teacher')
      .send({ question: { ...question(9) } })
      .expect(200);
  });
});
