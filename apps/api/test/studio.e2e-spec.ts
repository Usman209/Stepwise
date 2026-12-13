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

const evidenceStep = {
  ...legacyStep,
  checkType: 'evidence',
  checkConfig: {
    reviewer: 'peer',
    prompt: t('Paste your output'),
    rubric: [t('Output shows the app running')],
    acceptsFile: false,
  },
} as unknown as CreateStepDto;

describe('Studio API (7a.1 shell, 7a.2 drafts)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let prisma: PrismaService;
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};

  async function trackWithStep(
    institutionId: string | null,
    createdById: string,
    versions: number,
    status: 'draft' | 'published' = 'draft',
    legacy: CreateStepDto = legacyStep,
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
      data: stepCreateData(legacy, project.id, 0, false),
    });
    if (!versions) return { trackId, projectId: project.id, stepId: step.id };
    const definition = convertLegacyStep(legacy, {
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
    const draftWithLive = await trackWithStep(a.id, admin.id, 1);
    const evidence = await trackWithStep(a.id, admin.id, 0, 'draft', evidenceStep);
    Object.assign(id, {
      step: inA.stepId,
      track: inA.trackId,
      project: inA.projectId,
      platformStep: platform.stepId,
      emptyStep: empty.stepId,
      liveStep: live.stepId,
      liveStepDraftTrack: draftWithLive.stepId,
      evidenceStep: evidence.stepId,
      evidenceTrack: evidence.trackId,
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
    expect(res.body.latest).toMatchObject({ published: false, issues: [] });
    expect(res.body).toMatchObject({ editable: true, rubrics: [] });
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

  describe('drafts (7a.2)', () => {
    const put = (stepId: string, body: object, who = 'teacher') =>
      ctx.http().put(`/api/v1/studio/steps/${stepId}/draft`).set(bearer(tok[who])).send(body);
    const overview = async (stepId: string) =>
      (await get(stepId, 'teacher').expect(200)).body as {
        versions: { id: string; version: number; publishedAt: string | null }[];
        latest: {
          versionId: string;
          definition: Record<string, unknown>;
          issues: { path: string }[];
        } | null;
        rubrics: { id: string }[];
      };

    it('updates the draft in place, keeping published versions untouched', async () => {
      const before = await overview(id.step);
      const def = { ...before.latest!.definition, title: t('Run a container, saved') };
      const res = await put(id.step, {
        baseVersionId: before.latest!.versionId,
        definition: def,
      }).expect(200);
      expect(res.body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      expect(res.body.latest.definition.title).toEqual(t('Run a container, saved'));
      expect(res.body.latest.issues).toEqual([]);
      // The listing title follows the draft.
      expect(res.body.step.title).toEqual(t('Run a container, saved'));
      const audit = await prisma.auditLog.count({
        where: { action: 'step.draft_saved', subjectId: id.step },
      });
      expect(audit).toBe(1);
    });

    it('is safe to retry, and refuses a save based on an old version (409)', async () => {
      const now = await overview(id.step);
      const base = now.versions[1].id; // v1: someone else already added the v2 draft
      const same = { baseVersionId: base, definition: now.latest!.definition };
      await put(id.step, same).expect(200); // identical to the current draft: a retry
      const changed = {
        baseVersionId: base,
        definition: { ...now.latest!.definition, title: t('Other') },
      };
      const res = await put(id.step, changed).expect(409);
      expect(res.body.error.code).toBe('STEP_VERSION_CONFLICT');
    });

    it('adds a new draft after a published version', async () => {
      const live = await overview(id.liveStepDraftTrack);
      expect(live.versions).toHaveLength(1);
      const res = await put(id.liveStepDraftTrack, {
        baseVersionId: live.versions[0].id,
        definition: { ...live.latest!.definition, estimatedMinutes: 15 },
      }).expect(200);
      expect(
        res.body.versions.map((v: { version: number; publishedAt: string | null }) => [
          v.version,
          !!v.publishedAt,
        ]),
      ).toEqual([
        [2, false],
        [1, true],
      ]);
    });

    it('saves incomplete drafts and lists what is missing; the server owns id and schema version', async () => {
      const now = await overview(id.step);
      const def = {
        ...now.latest!.definition,
        id: randomUUID(),
        schemaVersion: 99,
        handIn: [],
        rubricId: randomUUID(),
      };
      const res = await put(id.step, {
        baseVersionId: now.latest!.versionId,
        definition: def,
      }).expect(200);
      expect(res.body.latest.definition).toMatchObject({ id: id.step, schemaVersion: 1 });
      const paths = res.body.latest.issues.map((i: { path: string }) => i.path);
      expect(paths).toEqual(expect.arrayContaining(['handIn', 'rubricId']));
    });

    it('refuses oversized drafts, published tracks, learners and other tenants', async () => {
      const now = await overview(id.step);
      const base = now.latest!.versionId;
      const huge = {
        ...now.latest!.definition,
        solutionMarkers: Array(300).fill('x'.repeat(1000)),
      };
      expect(
        (await put(id.step, { baseVersionId: base, definition: huge }).expect(413)).body.error.code,
      ).toBe('PAYLOAD_TOO_LARGE');
      const liveBase = (await overview(id.liveStep)).versions[0].id;
      const locked = await put(id.liveStep, { baseVersionId: liveBase, definition: {} }).expect(
        409,
      );
      expect(locked.body.error.code).toBe('CONTENT_LOCKED');
      await put(id.liveStep, { baseVersionId: liveBase, definition: {} }, 'learner').expect(403);
      await put(id.step, { baseVersionId: base, definition: {} }, 'otherTeacher').expect(404);
      await put(id.step, { baseVersionId: 'nope', definition: {} }).expect(400);
      // Malformed JSON is a client error, not a crash.
      const bad = await ctx
        .http()
        .put(`/api/v1/studio/steps/${id.step}/draft`)
        .set(bearer(tok.teacher))
        .set('content-type', 'application/json')
        .send('{"definition": ')
        .expect(400);
      expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('lets an author save drafts', async () => {
      const now = await overview(id.step);
      await put(
        id.step,
        { baseVersionId: now.latest!.versionId, definition: now.latest!.definition },
        'author',
      ).expect(200);
    });

    it('creates a step at the end of the project with a draft version', async () => {
      const res = await ctx
        .http()
        .post(`/api/v1/studio/projects/${id.project}/steps`)
        .set(bearer(tok.teacher))
        .send({ definition: { title: t('A new step'), type: 'graded' } })
        .expect(201);
      expect(res.body.step).toMatchObject({ position: 1, title: t('A new step') });
      expect(res.body.versions).toEqual([
        expect.objectContaining({ version: 1, publishedAt: null }),
      ]);
      expect(res.body.latest.definition).toMatchObject({
        id: res.body.step.id,
        title: t('A new step'),
      });
      expect(res.body.latest.issues.length).toBeGreaterThan(0);
      // It shows up in the track like any other step, and can be deleted with its draft.
      const track = await ctx
        .http()
        .get(`/api/v1/tracks/${id.track}`)
        .set(bearer(tok.teacher))
        .expect(200);
      expect(track.body.projects[0].steps.map((s: { id: string }) => s.id)).toContain(
        res.body.step.id,
      );
      await ctx
        .http()
        .delete(`/api/v1/steps/${res.body.step.id}`)
        .set(bearer(tok.teacher))
        .expect(204);
    });

    it('starts a pre-Phase-7 step from its legacy config, once', async () => {
      const from = () =>
        ctx
          .http()
          .post(`/api/v1/studio/steps/${id.emptyStep}/draft/from-legacy`)
          .set(bearer(tok.teacher));
      const first = await from().expect(201);
      expect(first.body.versions).toHaveLength(1);
      expect(first.body.latest).toMatchObject({
        published: false,
        issues: [],
        definition: { id: id.emptyStep, type: 'graded', handIn: [{ type: 'link' }] },
      });
      expect((await from().expect(201)).body.versions).toHaveLength(1);
    });

    it('a reviewed (evidence) legacy step gets its rubric, bound and valid', async () => {
      const res = await ctx
        .http()
        .post(`/api/v1/studio/steps/${id.evidenceStep}/draft/from-legacy`)
        .set(bearer(tok.teacher))
        .expect(201);
      expect(res.body.rubrics).toHaveLength(1);
      expect(res.body.latest.definition).toMatchObject({
        rubricId: res.body.rubrics[0].id,
        passRule: { kind: 'peers', requiredApprovals: 1 },
      });
      expect(res.body.latest.issues).toEqual([]);
      // The rubric comes with its criteria, for the editor's preview (7a.4).
      expect(res.body.rubrics[0].criteria).toEqual([
        expect.objectContaining({ label: expect.any(Object), maxPoints: expect.any(Number) }),
      ]);
    });

    it("gives a new step's editor the track's rubrics and pools (editors only)", async () => {
      const url = `/api/v1/studio/tracks/${id.evidenceTrack}/editor-context`;
      const res = await ctx.http().get(url).set(bearer(tok.author)).expect(200);
      expect(res.body.rubrics).toEqual([
        expect.objectContaining({ version: 1, criteria: expect.any(Array) }),
      ]);
      expect(res.body.pools).toEqual([]);
      await ctx.http().get(url).set(bearer(tok.learner)).expect(404);
      await ctx.http().get(url).set(bearer(tok.otherTeacher)).expect(404);
      await ctx.http().get(url).expect(401);
    });
  });
});
