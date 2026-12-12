import { RetentionService } from '../src/privacy/retention.service';
import {
  bearer,
  createPlatformAdmin,
  createTestApp,
  PASSWORD,
  resetDb,
  userWithRoles,
} from './utils';

process.env.AUTH_RATE_LIMIT_PER_MIN = '1000';

const t = (en: string) => ({ en });
const api = (path: string) => `/api/v1${path}`;

describe('Privacy (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let learner: string;
  let teacher: string;
  let enrollmentId: string;
  let cohortId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDb(ctx.prisma);
    const admin = await createPlatformAdmin(ctx.prisma);
    const inst = await ctx.prisma.institution.create({ data: { name: 'Uni', slug: 'uni' } });
    const trackId = crypto.randomUUID();
    await ctx.prisma.track.create({
      data: {
        id: trackId,
        lineageId: trackId,
        institutionId: inst.id,
        title: t('Track'),
        summary: t('S'),
        subject: 'DevOps',
        level: 'beginner',
        languages: ['en'],
        status: 'published',
        publishedAt: new Date(),
        createdById: admin.id,
        projects: {
          create: [
            {
              position: 1,
              title: t('P'),
              goal: t('G'),
              steps: {
                create: [
                  {
                    position: 1,
                    title: t('Step'),
                    task: t('Do it'),
                    why: t('Why'),
                    toolLevel: 'L1',
                    hints: [{ level: 1, text: t('Read the error') }],
                    checkType: 'evidence',
                    checkConfig: {
                      reviewer: 'teacher',
                      prompt: t('Explain'),
                      rubric: [t('Clear')],
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    });
    teacher = await userWithRoles(ctx, 'teacher@test.local', inst.id, ['teacher']);
    learner = await userWithRoles(ctx, 'learner@test.local', null, []);
    const c = await ctx
      .http()
      .post(api('/cohorts'))
      .set(bearer(teacher))
      .send({ institutionId: inst.id, trackId, name: 'Class' });
    cohortId = c.body.id;
    const code = await ctx
      .http()
      .post(api(`/cohorts/${cohortId}/join-code`))
      .set(bearer(teacher))
      .send({});
    const j = await ctx
      .http()
      .post(api('/cohorts/join'))
      .set(bearer(learner))
      .send({ code: code.body.code });
    enrollmentId = j.body.enrollmentId;
    const stepId = (await ctx.prisma.step.findFirstOrThrow({ where: { project: { trackId } } })).id;
    await ctx
      .http()
      .post(api(`/enrollments/${enrollmentId}/steps/${stepId}/attempts`))
      .set(bearer(learner))
      .send({ description: 'I ran the container and the port was already busy' })
      .expect(201);
  });

  afterAll(() => ctx.app.close());

  it('learners can see which staff viewed their evidence', async () => {
    await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/learners/${enrollmentId}/evidence`))
      .set(bearer(teacher))
      .expect(200);
    const log = await ctx.http().get(api('/me/access-log')).set(bearer(learner));
    expect(log.body).toHaveLength(1);
    expect(log.body[0]).toMatchObject({ viewer: 'teacher', enrollmentId });
  });

  it("exports the learner's own data as a download, without secrets", async () => {
    const res = await ctx.http().get(api('/me/export')).set(bearer(learner));
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.body.user.email).toBe('learner@test.local');
    expect(res.body.user.enrollments[0].steps[0].attempts[0].description).toContain(
      'port was already busy',
    );
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/passwordHash|tokenHash|argon2/);
  });

  it('retention removes old AI messages and expired join codes', async () => {
    const retention = ctx.app.get(RetentionService);
    const p = await ctx.prisma.stepProgress.findFirstOrThrow();
    await ctx.prisma.aiMessage.create({
      data: {
        progressId: p.id,
        kind: 'chat',
        role: 'learner',
        content: 'old',
        createdAt: new Date(Date.now() - 400 * 86_400_000),
      },
    });
    await ctx.prisma.cohort.update({
      where: { id: cohortId },
      data: { joinCodeExpiresAt: new Date(Date.now() - 1000) },
    });
    const result = await retention.run();
    expect(result.joinCodes).toBe(1);
    expect(await ctx.prisma.aiMessage.count({ where: { content: 'old' } })).toBe(0);
    const c = await ctx.prisma.cohort.findUniqueOrThrow({ where: { id: cohortId } });
    expect(c.joinCodeHash).toBeNull();
  });

  it('deleting needs the password; then data is gone and sign-in stops working', async () => {
    const wrong = await ctx
      .http()
      .delete(api('/me'))
      .set(bearer(learner))
      .send({ password: 'nope-nope-nope' });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('DELETE_NOT_CONFIRMED');

    const ok = await ctx
      .http()
      .delete(api('/me'))
      .set(bearer(learner))
      .send({ password: PASSWORD });
    expect(ok.status).toBe(204);

    expect(await ctx.prisma.enrollment.count({ where: { id: enrollmentId } })).toBe(0);
    expect(await ctx.prisma.attempt.count()).toBe(0);
    const u = await ctx.prisma.user.findFirstOrThrow({ where: { deletedAt: { not: null } } });
    expect(u.email).toMatch(/@deleted\.invalid$/);
    expect(u.displayName).toBe('Deleted user');
    expect(u.passwordHash).toBeNull();

    const login = await ctx
      .http()
      .post(api('/auth/login'))
      .send({ email: 'learner@test.local', password: PASSWORD });
    expect(login.status).toBe(401);
    // The email is free again for a fresh account.
    const again = await ctx
      .http()
      .post(api('/auth/register'))
      .send({ email: 'learner@test.local', password: PASSWORD, displayName: 'New Me' });
    expect(again.status).toBe(201);
  });

  it('platform admins must hand over before deleting themselves', async () => {
    const login = await ctx
      .http()
      .post(api('/auth/login'))
      .send({ email: 'root@test.local', password: PASSWORD });
    const res = await ctx
      .http()
      .delete(api('/me'))
      .set(bearer(login.body.accessToken))
      .send({ password: PASSWORD });
    expect(res.status).toBe(409);
  });
});
