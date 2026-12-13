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
 * Phase 7a.1 acceptance (API side of the studio shell): editors of a track get the step's
 * location, versions and permissions; everyone else is refused, and other tenants cannot
 * even tell the step exists.
 */

process.env.AUTH_RATE_LIMIT_PER_MIN = '1000';
const t = (en: string) => ({ en });

const legacyStep = {
  title: t('Run a container'),
  task: t('Run nginx and open it in the browser'),
  why: t('Ports can only be bound once'),
  toolLevel: 'L1',
  checkType: 'url',
  checkConfig: { expectStatus: 200, pathHint: '/' },
} as unknown as CreateStepDto;

describe('Studio shell API (7a.1)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let prisma: PrismaService;
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};

  async function trackWithStep(
    institutionId: string | null,
    createdById: string,
    versions: number,
    status: 'draft' | 'published' = 'draft',
  ) {
    const trackId = randomUUID();
    await prisma.track.create({
      data: {
        id: trackId,
        lineageId: trackId,
        institutionId,
        title: t('Docker basics'),
        summary: t('Containers from zero'),
        subject: 'DevOps',
        level: 'beginner',
        languages: ['en'],
        createdById,
        status,
      },
    });
    const project = await prisma.project.create({
      data: { trackId, position: 0, title: t('First project'), goal: t('Run things') },
    });
    const step = await prisma.step.create({
      data: stepCreateData(legacyStep, project.id, 0, false),
    });
    const definition = convertLegacyStep(legacyStep, {
      stepId: step.id,
      trackLevel: 'beginner',
      trackDefaultAiMode: 'hints_only',
    }).definition;
    for (let v = 1; v <= versions; v++) {
      await prisma.stepVersion.create({
        data: {
          stepId: step.id,
          tenantId: institutionId,
          version: v,
          definition: parseStep({ ...definition, title: t(`Run a container v${v}`) }),
          publishedAt: v === 1 ? new Date() : null,
        },
      });
    }
    return { trackId, projectId: project.id, stepId: step.id };
  }

  const get = (stepId: string, who?: string) => {
    const req = ctx.http().get(`/api/v1/studio/steps/${stepId}`);
    return who ? req.set(bearer(tok[who])) : req;
  };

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

    Object.assign(id, { a: a.id });
    const inA = await trackWithStep(a.id, admin.id, 2);
    const platform = await trackWithStep(null, admin.id, 1);
    const empty = await trackWithStep(a.id, admin.id, 0);
    const live = await trackWithStep(a.id, admin.id, 1, 'published');
    Object.assign(id, {
      step: inA.stepId,
      track: inA.trackId,
      project: inA.projectId,
      platformStep: platform.stepId,
      emptyStep: empty.stepId,
      liveStep: live.stepId,
    });
  });

  afterAll(() => ctx.app.close());

  it('gives a teacher the location, versions (newest first) and latest definition', async () => {
    const res = await get(id.step, 'teacher').expect(200);
    expect(res.body).toMatchObject({
      track: {
        id: id.track,
        institutionId: id.a,
        status: 'draft',
        revision: 1,
        title: t('Docker basics'),
      },
      project: { id: id.project, position: 0, title: t('First project') },
      step: { id: id.step, position: 0, title: t('Run a container'), aiGenerated: false },
      currentPublishedVersionId: null,
      can: { edit: true, publish: true },
    });
    expect(res.body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(res.body.versions[0].publishedAt).toBeNull();
    expect(res.body.versions[1].publishedAt).toEqual(expect.any(String));
    expect(res.body.latest.versionId).toBe(res.body.versions[0].id);
    expect(res.body.latest.definition).toMatchObject({
      id: id.step,
      type: 'graded',
      title: t('Run a container v2'),
      handIn: [{ type: 'link' }],
    });
  });

  it('lets an author edit but not publish', async () => {
    const res = await get(id.step, 'author').expect(200);
    expect(res.body.can).toEqual({ edit: true, publish: false });
  });

  it('refuses learners and other tenants; drafts stay invisible to them', async () => {
    // A learner may see a published track but never edit it.
    await get(id.liveStep, 'learner').expect(403);
    // Drafts and other tenants' tracks do not reveal that the step exists.
    await get(id.step, 'learner').expect(404);
    await get(id.step, 'otherTeacher').expect(404);
    await get(id.liveStep, 'otherTeacher').expect(404);
    await get(id.step).expect(401);
  });

  it('platform content is edited by the super-admin only', async () => {
    const res = await get(id.platformStep, 'admin').expect(200);
    expect(res.body.track.institutionId).toBeNull();
    expect(res.body.versions).toHaveLength(1);
    await get(id.platformStep, 'teacher').expect(404);
  });

  it('a step with no versions yet has no latest definition', async () => {
    const res = await get(id.emptyStep, 'teacher').expect(200);
    expect(res.body).toMatchObject({ versions: [], latest: null });
  });

  it('unknown or malformed ids are 404 / 400', async () => {
    await get(randomUUID(), 'teacher').expect(404);
    await get('not-a-uuid', 'teacher').expect(400);
  });
});
