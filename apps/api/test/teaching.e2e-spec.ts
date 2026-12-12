import { AI_PROVIDER } from '../src/ai/ai-provider';
import { FakeAiProvider } from '../src/ai/fake.provider';
import { JobQueueService } from '../src/jobs/job-queue.service';
import { bearer, createPlatformAdmin, createTestApp, resetDb, userWithRoles } from './utils';

process.env.AUTH_RATE_LIMIT_PER_MIN = '1000';

const t = (en: string) => ({ en });
const api = (path: string) => `/api/v1${path}`;

const QUESTIONS = [
  { prompt: t('Which flag publishes a port?'), options: [t('-v'), t('-p')], correct: [1] },
  {
    prompt: t('Which file builds an image?'),
    options: [t('Dockerfile'), t('README')],
    correct: [0],
  },
];

describe('Teaching and proof (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let fake: FakeAiProvider;
  let jobs: JobQueueService;
  let trackId: string;
  let steps: { quiz: string; peer: string; timed: string };
  let teacher: string;
  let outsider: string;
  const L: Record<'a' | 'b' | 'c', { token: string; enrollmentId: string }> = {
    a: { token: '', enrollmentId: '' },
    b: { token: '', enrollmentId: '' },
    c: { token: '', enrollmentId: '' },
  };
  let cohortId: string;
  let code: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    fake = ctx.app.get<FakeAiProvider>(AI_PROVIDER);
    jobs = ctx.app.get(JobQueueService);
    await resetDb(ctx.prisma);
    const admin = await createPlatformAdmin(ctx.prisma);
    const inst = await ctx.prisma.institution.create({
      data: { name: 'Test Uni', slug: 'test-uni' },
    });
    const otherInst = await ctx.prisma.institution.create({
      data: { name: 'Other Uni', slug: 'other-uni' },
    });

    trackId = crypto.randomUUID();
    await ctx.prisma.track.create({
      data: {
        id: trackId,
        lineageId: trackId,
        institutionId: inst.id,
        title: t('Docker basics'),
        summary: t('Learn by doing'),
        subject: 'DevOps',
        level: 'beginner',
        languages: ['en'],
        status: 'published',
        publishedAt: new Date(),
        defaultAiMode: 'hints_only',
        createdById: admin.id,
        projects: { create: [{ position: 1, title: t('P1'), goal: t('Ship it') }] },
      },
    });
    const project = await ctx.prisma.project.findFirstOrThrow({ where: { trackId } });
    const common = {
      projectId: project.id,
      task: t('Do it yourself'),
      why: t('Because'),
      toolLevel: 'L1' as const,
      maxHints: 2,
      hints: [{ level: 1, text: t('Read the error') }],
    };
    const quiz = await ctx.prisma.step.create({
      data: {
        ...common,
        position: 1,
        title: t('Quiz step'),
        checkType: 'quiz',
        checkConfig: { passMark: 1, questions: [QUESTIONS[0]] },
      },
    });
    const peer = await ctx.prisma.step.create({
      data: {
        ...common,
        position: 2,
        title: t('Peer step'),
        checkType: 'evidence',
        checkConfig: {
          reviewer: 'peer',
          prompt: t('Explain'),
          rubric: [t('Clear')],
          acceptsFile: false,
        },
      },
    });
    const timed = await ctx.prisma.step.create({
      data: {
        ...common,
        position: 3,
        title: t('No-AI test'),
        checkType: 'no_ai_test',
        checkConfig: { assessmentKey: 'fix-broken-setup', timeLimitMinutes: 30 },
      },
    });
    steps = { quiz: quiz.id, peer: peer.id, timed: timed.id };

    teacher = await userWithRoles(ctx, 'teacher@test.local', inst.id, ['teacher', 'author']);
    outsider = await userWithRoles(ctx, 'outsider@test.local', otherInst.id, ['teacher']);
    for (const k of ['a', 'b', 'c'] as const) {
      L[k].token = await userWithRoles(ctx, `learner${k}@test.local`, null, []);
    }
    await ctx.prisma.user.update({
      where: { email: 'learnera@test.local' },
      data: { displayName: 'Ayesha Khan' },
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });
  beforeEach(() => fake.reset());

  const step = (k: 'a' | 'b' | 'c', sid: string, suffix = '') =>
    api(`/enrollments/${L[k].enrollmentId}/steps/${sid}${suffix}`);
  const attempt = (k: 'a' | 'b' | 'c', sid: string) =>
    ctx
      .http()
      .post(step(k, sid, '/attempts'))
      .set(bearer(L[k].token))
      .send({ description: 'I tried running it and read the error' });

  it('teacher creates a class; other institutions cannot see it', async () => {
    const res = await ctx
      .http()
      .post(api('/cohorts'))
      .set(bearer(teacher))
      .send({
        institutionId: (
          await ctx.prisma.institution.findFirstOrThrow({ where: { slug: 'test-uni' } })
        ).id,
        trackId,
        name: 'BSCS Fall',
        groupSizeMin: 2,
        groupSizeMax: 4,
      });
    expect(res.status).toBe(201);
    cohortId = res.body.id;
    const hidden = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}`))
      .set(bearer(outsider));
    expect(hidden.status).toBe(404);
  });

  it('learners join with a code; a wrong code is rejected', async () => {
    const jc = await ctx
      .http()
      .post(api(`/cohorts/${cohortId}/join-code`))
      .set(bearer(teacher))
      .send({});
    expect(jc.status).toBe(201);
    code = jc.body.code;
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const bad = await ctx
      .http()
      .post(api('/cohorts/join'))
      .set(bearer(L.a.token))
      .send({ code: 'AAAA-BBBB' });
    expect(bad.status).toBe(404);
    expect(bad.body.error.code).toBe('JOIN_CODE_INVALID');

    for (const k of ['a', 'b', 'c'] as const) {
      // Lower case and no dash still works: codes get typed on phones.
      const res = await ctx
        .http()
        .post(api('/cohorts/join'))
        .set(bearer(L[k].token))
        .send({ code: code.replace('-', '').toLowerCase() });
      expect(res.status).toBe(200);
      L[k].enrollmentId = res.body.enrollmentId;
    }
  });

  it('staff author the pre/post tests; answer keys are validated', async () => {
    const bad = await ctx
      .http()
      .put(api(`/tracks/${trackId}/assessments/pre`))
      .set(bearer(teacher))
      .send({ title: t('Pre'), questions: [{ ...QUESTIONS[0], correct: [4] }] });
    expect(bad.status).toBe(400);
    for (const kind of ['pre', 'post']) {
      const res = await ctx
        .http()
        .put(api(`/tracks/${trackId}/assessments/${kind}`))
        .set(bearer(teacher))
        .send({ title: t(`${kind} test`), questions: QUESTIONS, timeLimitMin: 10, delayDays: 0 });
      expect(res.status).toBe(200);
    }
  });

  it('pre-test: timed, no answer keys sent, one submission only, then locked for editing', async () => {
    const list = await ctx
      .http()
      .get(api(`/enrollments/${L.a.enrollmentId}/assessments`))
      .set(bearer(L.a.token));
    expect(list.body.map((x: { kind: string; status: string }) => [x.kind, x.status])).toEqual([
      ['pre', 'open'],
      ['post', 'locked'],
    ]);

    const start = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/assessments/pre/start`))
      .set(bearer(L.a.token));
    expect(start.status).toBe(200);
    expect(JSON.stringify(start.body)).not.toContain('correct');
    expect(
      new Date(start.body.deadlineAt).getTime() - new Date(start.body.startedAt).getTime(),
    ).toBe(10 * 60_000);

    const submit = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/assessments/pre/submit`))
      .set(bearer(L.a.token))
      .send({ answers: [[1], [1]] });
    expect(submit.status).toBe(200);
    expect(submit.body).toMatchObject({ score: 0.5, late: false });

    const again = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/assessments/pre/submit`))
      .set(bearer(L.a.token))
      .send({ answers: [[1], [0]] });
    expect(again.body.error.code).toBe('ASSESSMENT_ALREADY_SUBMITTED');

    const post = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/assessments/post/start`))
      .set(bearer(L.a.token));
    expect(post.status).toBe(409);
    expect(post.body.error.code).toBe('ASSESSMENT_NOT_OPEN');

    const edit = await ctx
      .http()
      .put(api(`/tracks/${trackId}/assessments/pre`))
      .set(bearer(teacher))
      .send({ title: t('Pre'), questions: QUESTIONS });
    expect(edit.status).toBe(409);
  });

  it('auto-assigns mixed groups and rotates roles; learners see their group', async () => {
    const res = await ctx
      .http()
      .post(api(`/cohorts/${cohortId}/groups/auto-assign`))
      .set(bearer(teacher));
    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].members).toHaveLength(3);
    const groupId = res.body[0].id;
    await ctx
      .http()
      .patch(api(`/groups/${groupId}`))
      .set(bearer(teacher))
      .send({ externalChatUrl: 'https://chat.whatsapp.com/abc' })
      .expect(200);
    const rot = await ctx
      .http()
      .post(api(`/cohorts/${cohortId}/groups/rotate-roles`))
      .set(bearer(teacher));
    expect(rot.body[0].roles).toHaveLength(3);

    const mine = await ctx
      .http()
      .get(api(`/enrollments/${L.a.enrollmentId}`))
      .set(bearer(L.a.token));
    expect(mine.body.cohort).toEqual({ id: cohortId, name: 'BSCS Fall' });
    expect(mine.body.group.externalChatUrl).toBe('https://chat.whatsapp.com/abc');
    expect(mine.body.group.members).toHaveLength(3);
    expect(mine.body.group.myRoles).toHaveLength(1);
  });

  it('class AI override applies to the step for that class only', async () => {
    const put = await ctx
      .http()
      .put(api(`/cohorts/${cohortId}/ai-mode-overrides`))
      .set(bearer(teacher))
      .send({ overrides: { [steps.quiz]: 'no_ai' } });
    expect(put.status).toBe(200);
    const view = await ctx.http().get(step('a', steps.quiz)).set(bearer(L.a.token));
    expect(view.body.aiMode).toBe('no_ai');
    await ctx
      .http()
      .put(api(`/cohorts/${cohortId}/ai-mode-overrides`))
      .set(bearer(teacher))
      .send({ overrides: { [steps.quiz]: null } })
      .expect(200);
  });

  it('peer review: group members review, not yourself; changes requested lets the learner retry', async () => {
    await attempt('a', steps.quiz).expect(201);
    const check = await ctx
      .http()
      .post(step('a', steps.quiz, '/check'))
      .set(bearer(L.a.token))
      .send({ answers: [[1]] });
    expect(check.status).toBe(202);

    await attempt('a', steps.peer).expect(201);
    const sub = await ctx
      .http()
      .post(step('a', steps.peer, '/submissions'))
      .set(bearer(L.a.token))
      .send({ body: 'I published port 8080 and explained why in my notes.' });
    expect(sub.status).toBe(201);

    const ownQueue = await ctx.http().get(api('/me/peer-reviews')).set(bearer(L.a.token));
    expect(ownQueue.body).toHaveLength(0);
    const bQueue = await ctx.http().get(api('/me/peer-reviews')).set(bearer(L.b.token));
    expect(bQueue.body).toHaveLength(1);
    expect(bQueue.body[0].learner.displayName).toBe('Ayesha Khan');
    const submissionId = bQueue.body[0].id;

    const self = await ctx
      .http()
      .post(api(`/submissions/${submissionId}/reviews`))
      .set(bearer(L.a.token))
      .send({ decision: 'approved', feedback: 'Looks great to me' });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('CANNOT_REVIEW_OWN');

    const outsiderView = await ctx
      .http()
      .get(api(`/submissions/${submissionId}`))
      .set(bearer(outsider));
    expect(outsiderView.status).toBe(404);

    const changes = await ctx
      .http()
      .post(api(`/submissions/${submissionId}/reviews`))
      .set(bearer(L.b.token))
      .send({ decision: 'changes_requested', feedback: 'Please explain why the port matters.' });
    expect(changes.status).toBe(201);
    expect(changes.body.reviews[0]).toMatchObject({
      reviewerType: 'peer',
      decision: 'changes_requested',
    });

    const twice = await ctx
      .http()
      .post(api(`/submissions/${submissionId}/reviews`))
      .set(bearer(L.c.token))
      .send({ decision: 'approved', feedback: 'Fine by me now' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('SUBMISSION_ALREADY_REVIEWED');

    const retry = await ctx
      .http()
      .post(step('a', steps.peer, '/submissions'))
      .set(bearer(L.a.token))
      .send({
        body: 'Port 8080 on the host maps to 80 in the container, so the browser can reach it.',
      });
    expect(retry.status).toBe(201);
    const teacherQueue = await ctx
      .http()
      .get(api(`/submissions?cohortId=${cohortId}`))
      .set(bearer(teacher));
    expect(teacherQueue.body).toHaveLength(1);
    const ok = await ctx
      .http()
      .post(api(`/submissions/${teacherQueue.body[0].id}/reviews`))
      .set(bearer(teacher))
      .send({ decision: 'approved', feedback: 'Clear explanation.' });
    expect(ok.status).toBe(201);
    expect(ok.body.reviews[0].reviewerType).toBe('teacher');
  });

  it('no-AI test needs the timer before submitting, and records elapsed time', async () => {
    await attempt('a', steps.timed).expect(201);
    const early = await ctx
      .http()
      .post(step('a', steps.timed, '/submissions'))
      .set(bearer(L.a.token))
      .send({ body: 'I fixed the broken compose file by hand.' });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('TIMER_REQUIRED');

    const timer = await ctx
      .http()
      .post(step('a', steps.timed, '/timer'))
      .set(bearer(L.a.token));
    expect(timer.status).toBe(200);
    expect(timer.body.timeLimitMinutes).toBe(30);

    const sub = await ctx
      .http()
      .post(step('a', steps.timed, '/submissions'))
      .set(bearer(L.a.token))
      .send({ body: 'I fixed the broken compose file by hand.' });
    expect(sub.status).toBe(201);
    const row = await ctx.prisma.submission.findUniqueOrThrow({ where: { id: sub.body.id } });
    expect(row.elapsedSec).toBeGreaterThanOrEqual(0);

    await ctx
      .http()
      .post(api(`/submissions/${row.id}/reviews`))
      .set(bearer(teacher))
      .send({ decision: 'approved', feedback: 'Well done without help.' })
      .expect(201);
    const e = await ctx.prisma.enrollment.findUniqueOrThrow({ where: { id: L.a.enrollmentId } });
    expect(e.completedAt).not.toBeNull();
  });

  let certId: string;
  let publicId: string;

  it('certificate: only after completion, short name without consent, public verify page', async () => {
    const notYet = await ctx
      .http()
      .post(api(`/enrollments/${L.b.enrollmentId}/certificate`))
      .set(bearer(L.b.token));
    expect(notYet.body.error.code).toBe('ENROLLMENT_NOT_COMPLETED');

    const cert = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/certificate`))
      .set(bearer(L.a.token));
    expect(cert.status).toBe(200);
    expect(cert.body).toMatchObject({ displayName: 'Ayesha K.', valid: true });
    expect(cert.body.snapshot.evidence).toMatchObject({ stepsPassed: 3, stepsTotal: 3 });
    expect(cert.body.learningGain.status).toBe('pending');
    certId = cert.body.id;
    publicId = cert.body.publicId;

    const again = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/certificate`))
      .set(bearer(L.a.token));
    expect(again.body.publicId).toBe(publicId);

    const pub = await ctx.http().get(api(`/public/certificates/${publicId}`));
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toContain('learnera@');
    expect((await ctx.http().get(api('/public/certificates/nope'))).status).toBe(404);
  });

  it('delayed post-test opens after completion and the gain shows up', async () => {
    await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/assessments/post/start`))
      .set(bearer(L.a.token))
      .expect(200);
    const res = await ctx
      .http()
      .post(api(`/enrollments/${L.a.enrollmentId}/assessments/post/submit`))
      .set(bearer(L.a.token))
      .send({ answers: [[1], [0]] });
    expect(res.body.score).toBe(1);

    const pub = await ctx.http().get(api(`/public/certificates/${publicId}`));
    expect(pub.body.learningGain).toEqual({
      status: 'measured',
      pre: 0.5,
      post: 1,
      normalizedGain: 1,
    });

    const gain = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/learning-gain`))
      .set(bearer(teacher));
    expect(gain.body).toMatchObject({ learners: 3, withPre: 1, withBoth: 1, avgNormalizedGain: 1 });
    const hidden = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/learning-gain`))
      .set(bearer(outsider));
    expect(hidden.status).toBe(404);
  });

  it('staff can revoke a certificate; the public page then says so', async () => {
    const own = await ctx
      .http()
      .post(api(`/certificates/${certId}/revoke`))
      .set(bearer(L.a.token))
      .send({ reason: 'self' });
    expect(own.status).toBe(404);
    const res = await ctx
      .http()
      .post(api(`/certificates/${certId}/revoke`))
      .set(bearer(teacher))
      .send({ reason: 'Issued by mistake' });
    expect(res.status).toBe(200);
    const pub = await ctx.http().get(api(`/public/certificates/${publicId}`));
    expect(pub.body).toMatchObject({ valid: false, revokedReason: 'Issued by mistake' });
  });

  it('progress matrix and "needs attention" list: signals only, no grades or cheat flags', async () => {
    for (const k of ['b', 'c'] as const) {
      for (let i = 0; i < 3; i++) await attempt(k, steps.quiz).expect(201);
    }
    const progress = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/progress`))
      .set(bearer(teacher));
    expect(progress.body.steps.map((s: { sequence: number }) => s.sequence)).toEqual([1, 2, 3]);
    const a = progress.body.learners.find(
      (l: { enrollmentId: string }) => l.enrollmentId === L.a.enrollmentId,
    );
    expect(a).toMatchObject({ passed: 3, states: ['passed', 'passed', 'passed'] });

    const stuck = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/dashboard/stuck`))
      .set(bearer(teacher));
    expect(stuck.body).toHaveLength(2);
    expect(stuck.body[0].reasons).toContain('many_attempts');
    expect(JSON.stringify(stuck.body)).not.toMatch(/cheat|score|grade/i);
  });

  it('re-teach: AI sees aggregates only; the teacher approves or dismisses', async () => {
    const req = await ctx
      .http()
      .post(api(`/cohorts/${cohortId}/reteach-suggestions`))
      .set(bearer(teacher));
    expect(req.status).toBe(202);
    expect(req.body).toEqual({ queued: true, steps: 1 });
    await jobs.drain();
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].user).toContain('Learners struggling on this step: 2');
    expect(fake.calls[0].user).not.toMatch(/learner[bc]|tried running/);

    const list = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/reteach-suggestions`))
      .set(bearer(teacher));
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      status: 'proposed',
      learnerCount: 2,
      stepTitle: t('Quiz step'),
    });

    const ok = await ctx
      .http()
      .patch(api(`/reteach-suggestions/${list.body[0].id}`))
      .set(bearer(teacher))
      .send({ status: 'approved' });
    expect(ok.body.status).toBe('approved');
    const again = await ctx
      .http()
      .patch(api(`/reteach-suggestions/${list.body[0].id}`))
      .set(bearer(teacher))
      .send({ status: 'dismissed' });
    expect(again.body.error.code).toBe('ALREADY_DECIDED');
  });

  it('evidence view is staff-only and every view is audited', async () => {
    const outsiderView = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/learners/${L.a.enrollmentId}/evidence`))
      .set(bearer(outsider));
    expect(outsiderView.status).toBe(404);
    const res = await ctx
      .http()
      .get(api(`/cohorts/${cohortId}/learners/${L.a.enrollmentId}/evidence`))
      .set(bearer(teacher));
    expect(res.status).toBe(200);
    expect(res.body.steps).toHaveLength(3);
    expect(res.body.steps[1].submissions).toHaveLength(2);
    const audit = await ctx.prisma.auditLog.count({
      where: { action: 'learner.evidence_viewed', subjectId: L.a.enrollmentId },
    });
    expect(audit).toBe(1);
  });
});
