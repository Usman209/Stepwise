import { AI_PROVIDER, AiError } from '../src/ai/ai-provider';
import { FakeAiProvider } from '../src/ai/fake.provider';
import { JobQueueService } from '../src/jobs/job-queue.service';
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
const trackBody = (institutionId?: string) => ({
  institutionId,
  title: t('Docker basics'),
  summary: t('Containers from zero'),
  subject: 'DevOps',
  level: 'beginner',
  languages: ['en'],
});
const stepBody = {
  title: t('Run a container'),
  task: t('Run nginx and open it in the browser'),
  plantedProblems: [
    { title: t('Port busy'), symptom: t('EADDRINUSE'), realWorldContext: t('Common at work') },
  ],
  hints: [
    { level: 1, text: t('Read the error') },
    { level: 2, text: t('Something else uses the port') },
  ],
  maxHints: 2,
  why: t('Ports can only be bound once'),
  toolLevel: 'L1',
  checkType: 'url',
  checkConfig: { expectStatus: 200, pathHint: '/' },
  solutionMarkers: ['-p 8081:80'],
};

describe('Content engine (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let fake: FakeAiProvider;
  let jobs: JobQueueService;
  let instId: string;
  let tokens: Record<'admin' | 'author' | 'teacher' | 'learner' | 'outsider', string>;

  beforeAll(async () => {
    ctx = await createTestApp();
    fake = ctx.app.get<FakeAiProvider>(AI_PROVIDER);
    jobs = ctx.app.get(JobQueueService);
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    fake.reset();
    await createPlatformAdmin(ctx.prisma);
    const admin = (
      await ctx
        .http()
        .post('/api/v1/auth/login')
        .send({ email: 'root@test.local', password: PASSWORD })
    ).body.accessToken as string;
    instId = (
      await ctx
        .http()
        .post('/api/v1/institutions')
        .set(bearer(admin))
        .send({ name: 'Uni', slug: 'uni' })
    ).body.id;
    const other = (
      await ctx
        .http()
        .post('/api/v1/institutions')
        .set(bearer(admin))
        .send({ name: 'Other', slug: 'other' })
    ).body.id;
    tokens = {
      admin,
      author: await userWithRoles(ctx, 'author@test.local', instId, ['author']),
      teacher: await userWithRoles(ctx, 'teacher@test.local', instId, ['teacher']),
      learner: await userWithRoles(ctx, 'learner@test.local', instId, ['learner']),
      outsider: await userWithRoles(ctx, 'outsider@test.local', other, ['learner']),
    };
  });
  afterAll(() => ctx.app.close());

  const as = (who: keyof typeof tokens) => bearer(tokens[who]);

  async function draftTrackWithStep(who: keyof typeof tokens = 'author') {
    const track = await ctx
      .http()
      .post('/api/v1/tracks')
      .set(as(who))
      .send(trackBody(instId))
      .expect(201);
    const project = await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/projects`)
      .set(as(who))
      .send({ title: t('P1'), goal: t('Ship it') })
      .expect(201);
    const step = await ctx
      .http()
      .post(`/api/v1/projects/${project.body.id}/steps`)
      .set(as(who))
      .send(stepBody)
      .expect(201);
    return {
      trackId: track.body.id as string,
      projectId: project.body.id as string,
      stepId: step.body.id as string,
    };
  }

  async function publish(trackId: string) {
    await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/submit`)
      .set(as('author'))
      .send({})
      .expect(200);
    await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/approve`)
      .set(as('teacher'))
      .send({})
      .expect(200);
  }

  it('author drafts, cannot approve; teacher approves; learners see only a safe outline', async () => {
    const { trackId } = await draftTrackWithStep();

    // Draft is invisible to learners.
    await ctx.http().get(`/api/v1/tracks/${trackId}`).set(as('learner')).expect(404);
    expect((await ctx.http().get('/api/v1/tracks').set(as('learner'))).body.items).toHaveLength(0);

    await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/submit`)
      .set(as('author'))
      .send({ comment: 'ready' })
      .expect(200);
    const selfApprove = await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/approve`)
      .set(as('author'))
      .send({});
    expect(selfApprove.status).toBe(403);

    const approved = await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/approve`)
      .set(as('teacher'))
      .send({});
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('published');

    const outline = await ctx
      .http()
      .get(`/api/v1/tracks/${trackId}`)
      .set(as('learner'))
      .expect(200);
    expect(outline.body.view).toBe('outline');
    const s = outline.body.projects[0].steps[0];
    expect(s).toMatchObject({ toolLevel: 'L1', checkType: 'url', plantedProblemCount: 1 });
    for (const secret of ['hints', 'why', 'solutionMarkers', 'checkConfig', 'task'])
      expect(s).not.toHaveProperty(secret);
    expect(JSON.stringify(outline.body)).not.toContain('-p 8081:80');

    expect((await ctx.http().get('/api/v1/tracks').set(as('learner'))).body.items).toHaveLength(1);
    // Learners of another institution cannot see it.
    await ctx.http().get(`/api/v1/tracks/${trackId}`).set(as('outsider')).expect(404);

    const history = await ctx
      .http()
      .get(`/api/v1/tracks/${trackId}/reviews`)
      .set(as('teacher'))
      .expect(200);
    expect(history.body.map((r: { action: string }) => r.action)).toEqual(['submit', 'approve']);
  });

  it('learners and outsiders cannot author', async () => {
    await ctx.http().post('/api/v1/tracks').set(as('learner')).send(trackBody(instId)).expect(403);
    await ctx.http().post('/api/v1/tracks').set(as('outsider')).send(trackBody(instId)).expect(403);
    // Platform catalog tracks need a platform admin.
    await ctx.http().post('/api/v1/tracks').set(as('teacher')).send(trackBody()).expect(403);
    await ctx.http().post('/api/v1/tracks').set(as('admin')).send(trackBody()).expect(201);
  });

  it('published content is locked; changes go through a new revision', async () => {
    const { trackId, stepId } = await draftTrackWithStep();
    await publish(trackId);

    const edit = await ctx
      .http()
      .patch(`/api/v1/steps/${stepId}`)
      .set(as('author'))
      .send({ title: t('Changed') });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe('CONTENT_LOCKED');

    const rev = await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/revise`)
      .set(as('author'))
      .expect(201);
    expect(rev.body).toMatchObject({ status: 'draft', revision: 2, revisionOfId: trackId });
    expect(rev.body.projects[0].steps).toHaveLength(1);
    const again = await ctx.http().post(`/api/v1/tracks/${trackId}/revise`).set(as('author'));
    expect(again.body.error.code).toBe('REVISION_EXISTS');

    const newStepId = rev.body.projects[0].steps[0].id as string;
    await ctx
      .http()
      .patch(`/api/v1/steps/${newStepId}`)
      .set(as('author'))
      .send({ title: t('Improved') })
      .expect(200);
    // The published revision is untouched.
    const live = await ctx.http().get(`/api/v1/tracks/${trackId}`).set(as('learner')).expect(200);
    expect(live.body.projects[0].steps[0].title.en).toBe('Run a container');

    await publish(rev.body.id);
    const old = await ctx.prisma.track.findUniqueOrThrow({ where: { id: trackId } });
    expect(old.status).toBe('archived');
    const catalog = await ctx.http().get('/api/v1/tracks').set(as('learner'));
    expect(catalog.body.items.map((i: { id: string }) => i.id)).toEqual([rev.body.id]);
  });

  it('cannot submit an incomplete track; readiness explains why', async () => {
    const track = await ctx
      .http()
      .post('/api/v1/tracks')
      .set(as('author'))
      .send(trackBody(instId))
      .expect(201);
    const res = await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/submit`)
      .set(as('author'))
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONTENT_NOT_READY');
    expect(res.body.error.details.issues[0].code).toBe('TRACK_EMPTY');
  });

  it('validates check config against the check type', async () => {
    const { projectId, stepId } = await draftTrackWithStep();
    const bad = await ctx
      .http()
      .post(`/api/v1/projects/${projectId}/steps`)
      .set(as('author'))
      .send({ ...stepBody, checkType: 'github', checkConfig: { rules: [] } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('CHECK_CONFIG_INVALID');
    // Changing only the type re-validates the existing config against it.
    const swap = await ctx
      .http()
      .patch(`/api/v1/steps/${stepId}`)
      .set(as('author'))
      .send({ checkType: 'quiz' });
    expect(swap.body.error.code).toBe('CHECK_CONFIG_INVALID');
  });

  it('AI draft: creates unreviewed steps that block submission until a human confirms each one', async () => {
    const track = await ctx
      .http()
      .post('/api/v1/tracks')
      .set(as('author'))
      .send(trackBody(instId))
      .expect(201);
    const job = await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/ai-draft`)
      .set(as('author'))
      .send({
        brief: 'Teach beginners to run containers with Docker on their laptops.',
        projectCount: 1,
        stepsPerProject: 2,
      });
    expect(job.status).toBe(202);
    await jobs.drain();

    const done = await ctx
      .http()
      .get(`/api/v1/ai-draft-jobs/${job.body.id}`)
      .set(as('author'))
      .expect(200);
    expect(done.body).toMatchObject({
      status: 'succeeded',
      provider: 'fake',
      promptKey: 'authoring.track_draft',
      promptVersion: 1,
    });
    expect(done.body.result.stepCount).toBe(2);
    // Teacher brief is passed as wrapped data; prompt carries no user identity.
    expect(fake.calls[0].user).toContain('<teacher_brief>');
    expect(fake.calls[0].user).not.toContain('author@test.local');

    const tree = await ctx
      .http()
      .get(`/api/v1/tracks/${track.body.id}`)
      .set(as('author'))
      .expect(200);
    expect(tree.body.origin).toBe('ai_draft');
    const steps = tree.body.projects[0].steps as {
      id: string;
      aiGenerated: boolean;
      humanReviewedAt: string | null;
    }[];
    expect(steps.every((s) => s.aiGenerated && s.humanReviewedAt === null)).toBe(true);

    const blocked = await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/submit`)
      .set(as('author'))
      .send({});
    expect(blocked.status).toBe(409);
    expect(
      blocked.body.error.details.issues.filter(
        (i: { code: string }) => i.code === 'AI_STEP_NOT_REVIEWED',
      ),
    ).toHaveLength(2);

    for (const s of steps)
      await ctx.http().post(`/api/v1/steps/${s.id}/confirm-review`).set(as('author')).expect(200);
    await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/submit`)
      .set(as('author'))
      .send({})
      .expect(200);
    // Still needs a teacher.
    await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/approve`)
      .set(as('author'))
      .send({})
      .expect(403);
  });

  it('AI draft: invalid model output fails the job and writes nothing', async () => {
    const track = await ctx
      .http()
      .post('/api/v1/tracks')
      .set(as('author'))
      .send(trackBody(instId))
      .expect(201);
    fake.respondWith('authoring.track_draft', () => ({
      projects: [{ title: t('x'), goal: t('y'), steps: [{ title: t('only a title') }] }],
    }));
    const job = await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/ai-draft`)
      .set(as('author'))
      .send({ brief: 'Teach something useful about Docker here.' });
    await jobs.drain();
    const res = await ctx.http().get(`/api/v1/ai-draft-jobs/${job.body.id}`).set(as('author'));
    expect(res.body.status).toBe('failed');
    expect(res.body.error.code).toBe('AI_OUTPUT_INVALID');
    expect(await ctx.prisma.project.count({ where: { trackId: track.body.id } })).toBe(0);
  });

  it('AI draft: a model refusal fails the job cleanly', async () => {
    const track = await ctx
      .http()
      .post('/api/v1/tracks')
      .set(as('author'))
      .send(trackBody(instId))
      .expect(201);
    fake.respondWith('authoring.track_draft', () => new AiError('refused', 'declined'));
    const job = await ctx
      .http()
      .post(`/api/v1/tracks/${track.body.id}/ai-draft`)
      .set(as('author'))
      .send({ brief: 'Teach something useful about Docker here.' });
    await jobs.drain();
    const res = await ctx.http().get(`/api/v1/ai-draft-jobs/${job.body.id}`).set(as('author'));
    expect(res.body).toMatchObject({ status: 'failed', error: { code: 'AI_REFUSED' } });
  });

  it('AI draft is only allowed on draft tracks and for editors', async () => {
    const { trackId } = await draftTrackWithStep();
    const brief = { brief: 'Teach something useful about Docker here.' };
    await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/ai-draft`)
      .set(as('learner'))
      .send(brief)
      .expect(404);
    await publish(trackId);
    const res = await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/ai-draft`)
      .set(as('author'))
      .send(brief);
    expect(res.body.error.code).toBe('CONTENT_LOCKED');
  });

  it('request-changes sends a track back to draft with a comment', async () => {
    const { trackId, stepId } = await draftTrackWithStep();
    await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/submit`)
      .set(as('author'))
      .send({})
      .expect(200);
    // Locked while in review.
    await ctx
      .http()
      .patch(`/api/v1/steps/${stepId}`)
      .set(as('author'))
      .send({ title: t('x') })
      .expect(409);
    await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/request-changes`)
      .set(as('teacher'))
      .send({})
      .expect(400); // comment required
    const res = await ctx
      .http()
      .post(`/api/v1/tracks/${trackId}/request-changes`)
      .set(as('teacher'))
      .send({ comment: 'Add a planted problem' });
    expect(res.body.status).toBe('draft');
    await ctx
      .http()
      .patch(`/api/v1/steps/${stepId}`)
      .set(as('author'))
      .send({ title: t('x') })
      .expect(200);
  });

  it('reorders steps', async () => {
    const { projectId, stepId } = await draftTrackWithStep();
    const second = await ctx
      .http()
      .post(`/api/v1/projects/${projectId}/steps`)
      .set(as('author'))
      .send(stepBody)
      .expect(201);
    await ctx
      .http()
      .put(`/api/v1/projects/${projectId}/steps/order`)
      .set(as('author'))
      .send({ ids: [second.body.id, stepId] })
      .expect(204);
    await ctx
      .http()
      .put(`/api/v1/projects/${projectId}/steps/order`)
      .set(as('author'))
      .send({ ids: [stepId] })
      .expect(400);
    const steps = await ctx.prisma.step.findMany({
      where: { projectId },
      orderBy: { position: 'asc' },
    });
    expect(steps.map((s) => s.id)).toEqual([second.body.id, stepId]);
  });
});
