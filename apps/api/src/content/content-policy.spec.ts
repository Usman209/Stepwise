import {
  canApprove,
  canEdit,
  planTransition,
  readinessIssues,
  StepForReview,
  TrackForReview,
} from './content-policy';

const author = { roles: ['author' as const], isPlatformAdmin: false };
const teacher = { roles: ['teacher' as const], isPlatformAdmin: false };
const learner = { roles: ['learner' as const], isPlatformAdmin: false };
const admin = { roles: [], isPlatformAdmin: true };

describe('content permissions', () => {
  it('authors edit but never approve', () => {
    expect(canEdit(author, true)).toBe(true);
    expect(canApprove(author, true)).toBe(false);
  });
  it('teachers edit and approve; learners do neither', () => {
    expect(canApprove(teacher, true)).toBe(true);
    expect(canEdit(learner, true)).toBe(false);
  });
  it('only platform admins manage platform-catalog tracks', () => {
    expect(canEdit(teacher, false)).toBe(false);
    expect(canApprove(teacher, false)).toBe(false);
    expect(canApprove(admin, false)).toBe(true);
  });
});

describe('approval state machine', () => {
  it('follows draft → in_review → published → archived', () => {
    expect(planTransition('draft', 'submit', author, true)).toEqual({
      ok: true,
      from: 'draft',
      to: 'in_review',
    });
    expect(planTransition('in_review', 'approve', teacher, true)).toEqual({
      ok: true,
      from: 'in_review',
      to: 'published',
    });
    expect(planTransition('in_review', 'request_changes', teacher, true)).toMatchObject({
      ok: true,
      to: 'draft',
    });
    expect(planTransition('published', 'archive', teacher, true)).toMatchObject({
      ok: true,
      to: 'archived',
    });
  });

  it('an author cannot approve, even their own submission', () => {
    expect(planTransition('in_review', 'approve', author, true)).toEqual({
      ok: false,
      reason: 'FORBIDDEN',
    });
  });

  it('cannot skip review: a draft cannot be approved directly', () => {
    expect(planTransition('draft', 'approve', teacher, true)).toEqual({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
    expect(planTransition('draft', 'approve', admin, false)).toEqual({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
  });

  it('rejects other out-of-state actions', () => {
    expect(planTransition('published', 'submit', teacher, true)).toMatchObject({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
    expect(planTransition('archived', 'approve', teacher, true)).toMatchObject({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
  });
});

function step(over: Partial<StepForReview> = {}): StepForReview {
  return {
    id: 's1',
    title: { en: 'T' },
    task: { en: 'Task' },
    why: { en: 'Why' },
    plantedProblems: [],
    hints: [{ level: 1, text: { en: 'nudge' } }],
    maxHints: 3,
    toolLevel: 'L1',
    toolNotes: {},
    aiMode: null,
    checkType: 'url',
    checkConfig: { expectStatus: 200 },
    aiGenerated: false,
    humanReviewedAt: null,
    ...over,
  };
}
function track(steps: StepForReview[], over: Partial<TrackForReview> = {}): TrackForReview {
  return {
    title: { en: 'Track' },
    summary: { en: 'Summary' },
    languages: ['en'],
    defaultAiMode: 'hints_only',
    projects: [{ id: 'p1', title: { en: 'P' }, goal: { en: 'G' }, steps }],
    ...over,
  };
}
const codes = (t: TrackForReview) => readinessIssues(t).map((i) => i.code);

describe('readiness', () => {
  it('passes a complete human-written track', () => {
    expect(codes(track([step()]))).toEqual([]);
  });

  it('blocks AI-generated steps until a human confirms them', () => {
    expect(codes(track([step({ aiGenerated: true })]))).toContain('AI_STEP_NOT_REVIEWED');
    expect(codes(track([step({ aiGenerated: true, humanReviewedAt: new Date() })]))).toEqual([]);
  });

  it('requires a no-card option and safety rules for L3 cloud steps', () => {
    expect(codes(track([step({ toolLevel: 'L3' })]))).toEqual(
      expect.arrayContaining(['L3_NEEDS_NO_CARD_OPTION', 'L3_NEEDS_SAFETY_RULES']),
    );
    const ok = step({
      toolLevel: 'L3',
      toolNotes: { noCardOption: { en: 'Tunnel' }, safetyRules: [{ en: 'Budget alert' }] },
    });
    expect(codes(track([ok]))).toEqual([]);
  });

  it('requires hints unless the step is no-AI', () => {
    expect(codes(track([step({ hints: [] })]))).toContain('NO_HINTS');
    expect(codes(track([step({ hints: [], maxHints: 0, aiMode: 'no_ai' })]))).toEqual([]);
  });

  it('flags hints out of ladder order and invalid check configs', () => {
    const bad = step({
      hints: [
        { level: 3, text: { en: 'near' } },
        { level: 1, text: { en: 'nudge' } },
      ],
      checkConfig: { expectStatus: 99999 },
    });
    expect(codes(track([bad]))).toEqual(
      expect.arrayContaining(['HINTS_OUT_OF_ORDER', 'CHECK_CONFIG_INVALID']),
    );
  });

  it('requires every promised language to be filled', () => {
    const issues = readinessIssues(track([step()], { languages: ['en', 'ur'] }));
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((i) => i.code === 'MISSING_TRANSLATION' && i.locale === 'ur')).toBe(true);
  });

  it('flags empty tracks and projects', () => {
    expect(codes(track([], { projects: [] }))).toEqual(['TRACK_EMPTY']);
    expect(codes(track([]))).toEqual(['PROJECT_EMPTY']);
  });
});

describe('readinessIssues: answers in learner-visible text', () => {
  it('flags a hint that contains a solution marker, however it is formatted', () => {
    const step = {
      id: 's1',
      title: { en: 'Fix the port' },
      task: { en: 'Make the app reachable' },
      why: { en: 'Ports matter' },
      plantedProblems: [],
      hints: [
        { level: 1, text: { en: 'Read the error' } },
        { level: 2, text: { en: 'Just add Expose-3000 to the Dockerfile' } },
      ],
      maxHints: 2,
      toolLevel: 'L1' as const,
      toolNotes: {},
      aiMode: null,
      checkType: 'evidence' as const,
      checkConfig: { reviewer: 'teacher', prompt: { en: 'Explain' }, rubric: [{ en: 'Clear' }] },
      aiGenerated: false,
      humanReviewedAt: null,
      solutionMarkers: ['EXPOSE 3000'],
    };
    const issues = readinessIssues({
      title: { en: 'T' },
      summary: { en: 'S' },
      languages: ['en'],
      defaultAiMode: 'hints_only',
      projects: [{ id: 'p', title: { en: 'P' }, goal: { en: 'G' }, steps: [step] }],
    });
    expect(issues).toContainEqual({
      code: 'SOLUTION_VISIBLE',
      path: 'projects.0.steps.0.hints.1.text',
      stepId: 's1',
    });
  });
});
