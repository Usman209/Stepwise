import { randomUUID } from 'node:crypto';
import type { StepDefinitionInput } from '@stepwise/schema';
import { createTestApp, resetDb } from './utils';
import type { PrismaService } from '../src/prisma/prisma.service';
import { SubmissionService, type Actor } from '../src/submissions/submission.service';
import { AppException } from '../src/common/errors/app.exception';

/*
 * Phase 7.0.5 acceptance: SubmissionService runs the state machine against the database.
 * Every transition writes a decision and an audit entry, checks who is acting, and rejects
 * illegal moves with typed errors.
 */

const sha = (c: string) => c.repeat(64);
const ids: Record<string, string> = {};

function stepDef(overrides: Partial<StepDefinitionInput>): StepDefinitionInput {
  return {
    id: randomUUID(),
    type: 'graded',
    difficulty: 'intermediate',
    title: { en: 'Explain your deployment' },
    instructions: { en: 'Write what you deployed and why.' },
    handIn: [{ id: 'note', type: 'short_written', prompt: { en: 'Your note' } }],
    checks: [],
    passRule: { kind: 'teacher' },
    aiMode: 'graded_hint',
    ...overrides,
  };
}

const handIn = (text = 'I deployed the app with a health check.') => ({
  takenAt: '2026-12-12T10:00:00.000Z',
  items: [{ handInId: 'note', type: 'short_written', text, sha256: sha('a') }],
});

const code = (p: Promise<unknown>) =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof AppException ? e.code : `unexpected: ${String(e)}`),
  );

describe('SubmissionService (7.0.5)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let prisma: PrismaService;
  let service: SubmissionService;
  let A: string;

  const learner = (): Actor => ({ kind: 'learner', userId: ids.learner });
  const teacher = (): Actor => ({ kind: 'teacher', userId: ids.teacher });
  const system: Actor = { kind: 'system', job: 'check-runner' };

  async function publishedVersion(trackStepId: string, version: number, def: StepDefinitionInput) {
    return prisma.stepVersion.create({
      data: { stepId: trackStepId, version, definition: def, publishedAt: new Date() },
    });
  }

  const start = (stepVersionId: string, learnerId = ids.learner) =>
    service.start({ tenantId: A, learnerId, stepVersionId });
  const move = (
    submissionId: string,
    to: Parameters<SubmissionService['transition']>[0]['to'],
    actor: Actor,
    extra = {},
  ) => service.transition({ tenantId: A, submissionId, to, actor, ...extra });

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.prisma;
    service = ctx.app.get(SubmissionService);
    await resetDb(prisma);

    const user = (n: string) =>
      prisma.user.create({ data: { email: `${n}@test.local`, displayName: n } });
    const [author, learnerU, peer, peer2, teacherU, outsider] = await Promise.all(
      ['author', 'learner', 'peer', 'peer2', 'teacher', 'outsider'].map(user),
    );
    Object.assign(ids, {
      learner: learnerU.id,
      peer: peer.id,
      peer2: peer2.id,
      teacher: teacherU.id,
      outsider: outsider.id,
    });

    const inst = await prisma.institution.create({ data: { name: 'Uni', slug: 'uni' } });
    const other = await prisma.institution.create({ data: { name: 'Other', slug: 'other' } });
    A = inst.id;
    ids.B = other.id;
    await prisma.membership.createMany({
      data: [
        { userId: learnerU.id, institutionId: A, role: 'learner' },
        { userId: peer.id, institutionId: A, role: 'learner' },
        { userId: peer2.id, institutionId: A, role: 'learner' },
        { userId: teacherU.id, institutionId: A, role: 'teacher' },
        { userId: outsider.id, institutionId: other.id, role: 'teacher' },
      ],
    });

    const trackId = randomUUID();
    const track = await prisma.track.create({
      data: {
        id: trackId,
        lineageId: trackId,
        institutionId: A,
        title: { en: 'T' },
        summary: { en: 'S' },
        subject: 'devops',
        level: 'intermediate',
        languages: ['en'],
        createdById: author.id,
        projects: { create: { position: 1, title: { en: 'P' }, goal: { en: 'G' } } },
      },
      include: { projects: true },
    });
    const mkStep = (position: number) =>
      prisma.step.create({
        data: {
          projectId: track.projects[0].id,
          position,
          title: { en: 'S' },
          task: { en: 'T' },
          why: { en: 'W' },
          toolLevel: 'L1',
          checkType: 'quiz',
          checkConfig: {},
        },
      });
    const [s1, s2, s3, s4] = await Promise.all([1, 2, 3, 4].map(mkStep));

    const rubric = await prisma.rubric.create({ data: { trackId } });
    const rubricDef = {
      id: rubric.id,
      title: { en: 'Write-up' },
      criteria: [
        { id: 'clarity', label: { en: 'Clarity' }, maxPoints: 4, guidance: { en: 'Clear.' } },
        { id: 'accuracy', label: { en: 'Accuracy' }, maxPoints: 4, guidance: { en: 'Right.' } },
      ],
    };
    await prisma.rubricVersion.create({
      data: { rubricId: rubric.id, version: 1, definition: rubricDef },
    });

    ids.teacherStep = (await publishedVersion(s1.id, 1, stepDef({ rubricId: rubric.id }))).id;
    ids.peerStep = (
      await publishedVersion(
        s2.id,
        1,
        stepDef({ rubricId: rubric.id, passRule: { kind: 'peers', requiredApprovals: 2 } }),
      )
    ).id;
    ids.autoStep = (
      await publishedVersion(
        s3.id,
        1,
        stepDef({
          type: 'practice',
          aiMode: 'practice_full',
          handIn: [{ id: 'note', type: 'short_written', prompt: { en: 'Note' } }],
          checks: [{ handInId: 'note', type: 'short_written', minWords: 3 }],
          passRule: { kind: 'automatic' },
        }),
      )
    ).id;
    ids.aiStep = (
      await publishedVersion(
        s4.id,
        1,
        stepDef({
          type: 'practice',
          aiMode: 'practice_full',
          rubricId: rubric.id,
          checks: [{ handInId: 'note', type: 'short_written', minWords: 3 }],
          passRule: { kind: 'combined', all: [{ kind: 'automatic' }, { kind: 'ai_auto' }] },
        }),
      )
    ).id;
  });

  afterAll(() => ctx.app.close());

  it('1. happy path: hand in → evaluating → teacher passes, with decisions and audit entries', async () => {
    const sub = await start(ids.teacherStep);
    expect(sub).toMatchObject({ state: 'in_progress', tenantId: A, attemptCount: 0 });
    expect(sub.rubricVersionId).not.toBeNull();
    expect(await start(ids.teacherStep)).toMatchObject({ id: sub.id }); // start is idempotent

    await move(sub.id, 'submitted', learner(), { snapshot: handIn() });
    await move(sub.id, 'evaluating', system);
    const passed = await move(sub.id, 'passed', teacher(), {
      reason: 'Clear and correct.',
      rubricScores: { clarity: 4, accuracy: 3 },
    });
    expect(passed.submission.state).toBe('passed');

    const decisions = await prisma.decision.findMany({
      where: { submissionId: sub.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(decisions.map((d) => [d.fromState, d.toState, d.decidedByKind])).toEqual([
      ['in_progress', 'submitted', 'learner'],
      ['submitted', 'evaluating', 'system'],
      ['evaluating', 'passed', 'teacher'],
    ]);
    expect(decisions[2]).toMatchObject({
      decidedById: ids.teacher,
      rubricScores: { clarity: 4, accuracy: 3 },
      tenantId: A,
    });

    const audit = await prisma.auditLog.findMany({
      where: { subjectId: sub.id, action: 'submission.transition' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((a) => [a.before, a.after])).toEqual([
      [{ state: 'in_progress' }, { state: 'submitted' }],
      [{ state: 'submitted' }, { state: 'evaluating' }],
      [{ state: 'evaluating' }, { state: 'passed' }],
    ]);
    expect(audit.every((a) => a.tenantId === A)).toBe(true);
    const attempt = await prisma.submissionAttempt.findFirstOrThrow({
      where: { submissionId: sub.id },
    });
    expect(attempt).toMatchObject({ attemptNo: 1, state: 'passed' });
  });

  it('2. rejects an illegal transition with ILLEGAL_TRANSITION and writes nothing', async () => {
    const sub = await start(ids.peerStep);
    expect(await code(move(sub.id, 'passed', teacher(), { reason: 'skip' }))).toBe(
      'ILLEGAL_TRANSITION',
    );
    expect(await prisma.decision.count({ where: { submissionId: sub.id } })).toBe(0);
  });

  it('3. only the owner hands in; others get FORBIDDEN', async () => {
    const sub = await start(ids.peerStep);
    expect(
      await code(
        move(sub.id, 'submitted', { kind: 'learner', userId: ids.peer }, { snapshot: handIn() }),
      ),
    ).toBe('FORBIDDEN');
  });

  it('4. a decider without the right for this step gets TRANSITION_NOT_ALLOWED', async () => {
    const sub = await start(ids.teacherStep, ids.peer);
    await move(sub.id, 'submitted', { kind: 'learner', userId: ids.peer }, { snapshot: handIn() });
    // A learner cannot move work into evaluation; peers cannot pass a teacher-reviewed step.
    expect(await code(move(sub.id, 'evaluating', learner()))).toBe('TRANSITION_NOT_ALLOWED');
    await move(sub.id, 'evaluating', system);
    expect(
      await code(
        move(sub.id, 'passed', { kind: 'peer', userId: ids.peer2 }, { reason: 'looks good' }),
      ),
    ).toBe('TRANSITION_NOT_ALLOWED');
  });

  it('5. peers decide on peer-reviewed steps, but never on their own work, and must be in the institution', async () => {
    const sub = await start(ids.peerStep);
    await move(sub.id, 'submitted', learner(), { snapshot: handIn() });
    await move(sub.id, 'evaluating', system);
    expect(
      await code(move(sub.id, 'passed', { kind: 'peer', userId: ids.learner }, { reason: 'mine' })),
    ).toBe('FORBIDDEN');
    expect(
      await code(move(sub.id, 'passed', { kind: 'peer', userId: ids.outsider }, { reason: 'x' })),
    ).toBe('FORBIDDEN');
    const res = await move(
      sub.id,
      'changes_requested',
      { kind: 'peer', userId: ids.peer },
      { reason: 'Add the URL.' },
    );
    expect(res.submission.state).toBe('changes_requested');
  });

  it('6. changes requested → new attempt; earlier attempts are kept unchanged', async () => {
    const sub = await prisma.stepSubmission.findFirstOrThrow({
      where: { stepVersionId: ids.peerStep, learnerId: ids.learner },
    });
    const res = await move(sub.id, 'submitted', learner(), {
      snapshot: handIn('Second try, with the URL.'),
    });
    expect(res.submission).toMatchObject({ attemptCount: 2, state: 'submitted' });
    const attempts = await prisma.submissionAttempt.findMany({
      where: { submissionId: sub.id },
      orderBy: { attemptNo: 'asc' },
    });
    expect(attempts.map((a) => [a.attemptNo, a.state])).toEqual([
      [1, 'changes_requested'],
      [2, 'submitted'],
    ]);
    expect(attempts[0].snapshot).toMatchObject({
      items: [{ text: 'I deployed the app with a health check.' }],
    });
  });

  it('7. failed checks → the learner fixes it and hands in again (gap 1)', async () => {
    const sub = await start(ids.autoStep);
    await move(sub.id, 'submitted', learner(), { snapshot: handIn('too short') });
    await move(sub.id, 'evaluating', system);
    await move(sub.id, 'failed_checks', system);
    const again = await move(sub.id, 'submitted', learner(), {
      snapshot: handIn('Now it has enough words in it.'),
    });
    expect(again.submission).toMatchObject({ state: 'submitted', attemptCount: 2 });
    await move(sub.id, 'evaluating', system);
    expect((await move(sub.id, 'passed', system)).submission.state).toBe('passed');
  });

  it('8. learner appeals a rejection; teacher denies it, then grants a later one (gap 2)', async () => {
    const sub = await start(ids.autoStep, ids.peer);
    const asPeerLearner: Actor = { kind: 'learner', userId: ids.peer };
    await move(sub.id, 'submitted', asPeerLearner, { snapshot: handIn('short') });
    await move(sub.id, 'evaluating', system);
    await move(sub.id, 'failed_checks', system);

    expect(await code(move(sub.id, 'under_appeal', asPeerLearner))).toBe('REASON_REQUIRED');
    await move(sub.id, 'under_appeal', asPeerLearner, {
      reason: 'The check counted my words wrongly.',
    });
    expect(await code(move(sub.id, 'passed', asPeerLearner, { reason: 'me' }))).toBe(
      'TRANSITION_NOT_ALLOWED',
    );
    const denied = await move(sub.id, 'changes_requested', teacher(), {
      reason: 'Three words are needed.',
    });
    expect(denied.submission.state).toBe('changes_requested');

    await move(sub.id, 'under_appeal', asPeerLearner, { reason: 'I asked my teacher in class.' });
    const granted = await move(sub.id, 'passed', teacher(), { reason: 'Agreed after discussion.' });
    expect(granted.submission.state).toBe('passed');
  });

  it('9. teacher disputes a pass and overrides it; overridden is terminal', async () => {
    const sub = await prisma.stepSubmission.findFirstOrThrow({
      where: { stepVersionId: ids.teacherStep, learnerId: ids.learner },
    });
    await move(sub.id, 'under_appeal', teacher(), { reason: 'Copied from a classmate.' });
    const res = await move(sub.id, 'overridden', teacher(), {
      reason: 'Not the learner’s own work.',
    });
    expect(res.submission.state).toBe('overridden');
    for (const to of ['passed', 'submitted', 'under_appeal', 'changes_requested'] as const) {
      expect(await code(move(sub.id, to, teacher(), { reason: 'again', snapshot: handIn() }))).toBe(
        'ILLEGAL_TRANSITION',
      );
    }
  });

  it('10. AI auto-pass is refused while the institution has it off, allowed once on', async () => {
    const sub = await start(ids.aiStep);
    await move(sub.id, 'submitted', learner(), { snapshot: handIn() });
    await move(sub.id, 'evaluating', system);
    const ai: Actor = { kind: 'ai', model: 'test-model', promptVersion: 'reviewer@1' };
    const scores = { clarity: 3, accuracy: 3 };
    expect(
      await code(move(sub.id, 'passed', ai, { reason: 'Meets the rubric.', rubricScores: scores })),
    ).toBe('TRANSITION_NOT_ALLOWED');
    await prisma.institution.update({ where: { id: A }, data: { aiAutoPassAllowed: true } });
    const res = await move(sub.id, 'passed', ai, {
      reason: 'Meets the rubric.',
      rubricScores: scores,
    });
    expect(res.decision).toMatchObject({
      decidedByKind: 'ai',
      decidedById: null,
      aiModel: 'test-model',
      aiPromptVersion: 'reviewer@1',
    });
    await prisma.institution.update({ where: { id: A }, data: { aiAutoPassAllowed: false } });
  });

  it('11. retrying the same transition returns the original decision (idempotent)', async () => {
    const sub = await start(ids.teacherStep, ids.peer2);
    const peer2: Actor = { kind: 'learner', userId: ids.peer2 };
    const first = await move(sub.id, 'submitted', peer2, { snapshot: handIn() });
    const retry = await move(sub.id, 'submitted', peer2, { snapshot: handIn() });
    expect(retry.replayed).toBe(true);
    expect(retry.decision.id).toBe(first.decision.id);
    expect(await prisma.decision.count({ where: { submissionId: sub.id } })).toBe(1);
    expect(await prisma.submissionAttempt.count({ where: { submissionId: sub.id } })).toBe(1);
  });

  it('12. a stale expectedState is rejected', async () => {
    const sub = await prisma.stepSubmission.findFirstOrThrow({ where: { learnerId: ids.peer2 } });
    expect(await code(move(sub.id, 'evaluating', system, { expectedState: 'in_progress' }))).toBe(
      'SUBMISSION_STATE_CHANGED',
    );
  });

  it('13. hand-ins must match the step, and rubric scores the pinned rubric', async () => {
    const sub = await start(ids.peerStep, ids.peer2);
    const peer2: Actor = { kind: 'learner', userId: ids.peer2 };
    expect(await code(move(sub.id, 'submitted', peer2))).toBe('INVALID_SNAPSHOT');
    expect(
      await code(move(sub.id, 'submitted', peer2, { snapshot: { takenAt: 'x', items: [] } })),
    ).toBe('INVALID_SNAPSHOT');
    const wrongType = {
      takenAt: '2026-12-12T10:00:00.000Z',
      items: [{ handInId: 'note', type: 'pasted_output', text: 'x', sha256: sha('b') }],
    };
    expect(await code(move(sub.id, 'submitted', peer2, { snapshot: wrongType }))).toBe(
      'INVALID_SNAPSHOT',
    );

    await move(sub.id, 'submitted', peer2, { snapshot: handIn() });
    await move(sub.id, 'evaluating', system);
    const peer: Actor = { kind: 'peer', userId: ids.peer };
    for (const rubricScores of [
      { clarity: 5, accuracy: 1 },
      { clarity: 2 },
      { clarity: 1, accuracy: 1, extra: 1 },
      { clarity: 1.5, accuracy: 1 },
    ]) {
      expect(await code(move(sub.id, 'passed', peer, { reason: 'ok', rubricScores }))).toBe(
        'INVALID_RUBRIC_SCORES',
      );
    }
    expect(await code(move(sub.id, 'passed', peer, { reason: '   ' }))).toBe('REASON_REQUIRED');
    expect(
      (
        await move(sub.id, 'passed', peer, {
          reason: 'Good.',
          rubricScores: { clarity: 3, accuracy: 4 },
        })
      ).submission.state,
    ).toBe('passed');
  });

  it("14. another institution's teacher cannot see or decide on the submission", async () => {
    const sub = await prisma.stepSubmission.findFirstOrThrow({
      where: { learnerId: ids.peer2, stepVersionId: ids.teacherStep },
    });
    // Working in their own tenant: the row is invisible (row-level security).
    expect(
      await code(
        service.transition({
          tenantId: ids.B,
          submissionId: sub.id,
          to: 'evaluating',
          actor: system,
        }),
      ),
    ).toBe('NOT_FOUND');
    // Claiming tenant A without a teacher membership there.
    await move(sub.id, 'evaluating', system);
    expect(
      await code(
        move(sub.id, 'passed', { kind: 'teacher', userId: ids.outsider }, { reason: 'x' }),
      ),
    ).toBe('FORBIDDEN');
  });
});
