import { SUBMISSION_STATES, type PassRule, type SubmissionState } from '@stepwise/schema';
import {
  checkTransition,
  legalEdges,
  type DeciderKind,
  type TransitionContext,
} from './submission-machine';

const KINDS: DeciderKind[] = ['learner', 'teacher', 'peer', 'ai', 'system'];

const step = (
  passRule: PassRule,
  type: 'practice' | 'graded' | 'no_ai_test' = 'practice',
  aiMode = 'practice_full' as const,
) => ({ passRule, type, aiMode }) as TransitionContext['step'];

const automatic = step({ kind: 'automatic' });
const teacher = step(
  { kind: 'teacher', requireChecksFirst: true },
  'graded',
  'graded_hint' as never,
);
const peers = step(
  { kind: 'peers', requiredApprovals: 2, teacherFallbackHours: 72 },
  'graded',
  'graded_hint' as never,
);
const aiAuto = step({
  kind: 'combined',
  all: [{ kind: 'automatic' }, { kind: 'ai_auto', minConfidence: 0.75 }],
});
const noAiTest = step(
  { kind: 'combined', all: [{ kind: 'automatic' }, { kind: 'teacher', requireChecksFirst: true }] },
  'no_ai_test',
  'disabled' as never,
);

const check = (
  from: SubmissionState,
  to: SubmissionState,
  by: DeciderKind,
  s = automatic,
  aiAllowed = false,
) => checkTransition({ from, to, by, step: s, tenantAiAutoPassAllowed: aiAllowed });

/** The agreed machine, written out by hand (the test must not derive it from the code). */
const LEGAL: [SubmissionState, SubmissionState, DeciderKind][] = [
  ['in_progress', 'submitted', 'learner'],
  ['submitted', 'evaluating', 'system'],
  ['evaluating', 'passed', 'system'],
  ['evaluating', 'passed', 'teacher'],
  ['evaluating', 'passed', 'peer'],
  ['evaluating', 'passed', 'ai'],
  ['evaluating', 'changes_requested', 'teacher'],
  ['evaluating', 'changes_requested', 'peer'],
  ['evaluating', 'failed_checks', 'system'],
  ['failed_checks', 'submitted', 'learner'],
  ['failed_checks', 'under_appeal', 'learner'],
  ['changes_requested', 'submitted', 'learner'],
  ['changes_requested', 'under_appeal', 'learner'],
  ['passed', 'under_appeal', 'teacher'],
  ['under_appeal', 'passed', 'teacher'],
  ['under_appeal', 'overridden', 'teacher'],
  ['under_appeal', 'changes_requested', 'teacher'],
];
const key = (e: { from: string; to: string; by: string } | [string, string, string]) =>
  Array.isArray(e) ? e.join('>') : `${e.from}>${e.to}>${e.by}`;

describe('submission state machine', () => {
  it('has exactly the agreed edges', () => {
    expect(legalEdges().map(key).sort()).toEqual(LEGAL.map(key).sort());
  });

  // Every combination of states and deciders: 8 × 8 × 5 = 320 cases.
  const all = SUBMISSION_STATES.flatMap((from) =>
    SUBMISSION_STATES.flatMap((to) =>
      KINDS.map((by) => [from, to, by] as [SubmissionState, SubmissionState, DeciderKind]),
    ),
  );
  const legal = new Set(LEGAL.map(key));

  it.each(all.filter((c) => !legal.has(key(c))))('rejects %s → %s by %s', (from, to, by) => {
    const verdict = check(from, to, by);
    expect(verdict.ok).toBe(false);
    // No edge at all, or an edge this decider may not take.
    const edgeExists = LEGAL.some(([f, t]) => f === from && t === to);
    expect(verdict).toMatchObject({
      code: edgeExists ? 'TRANSITION_NOT_ALLOWED' : 'ILLEGAL_TRANSITION',
    });
  });

  it('overridden is terminal', () => {
    for (const to of SUBMISSION_STATES)
      for (const by of KINDS) expect(check('overridden', to, by).ok).toBe(false);
  });

  describe('legal edges under each pass rule', () => {
    it.each([
      ['in_progress', 'submitted', 'learner'],
      ['submitted', 'evaluating', 'system'],
      ['evaluating', 'failed_checks', 'system'],
      ['failed_checks', 'submitted', 'learner'],
      ['failed_checks', 'under_appeal', 'learner'],
      ['changes_requested', 'submitted', 'learner'],
      ['changes_requested', 'under_appeal', 'learner'],
      ['passed', 'under_appeal', 'teacher'],
      ['under_appeal', 'passed', 'teacher'],
      ['under_appeal', 'overridden', 'teacher'],
      ['under_appeal', 'changes_requested', 'teacher'],
      ['evaluating', 'changes_requested', 'teacher'],
    ] as [SubmissionState, SubmissionState, DeciderKind][])(
      'allows %s → %s by %s on any step',
      (from, to, by) => {
        for (const s of [automatic, teacher, peers, aiAuto, noAiTest])
          expect(check(from, to, by, s, true)).toEqual({ ok: true });
      },
    );

    it('a teacher can always pass', () => {
      for (const s of [automatic, teacher, peers, aiAuto, noAiTest])
        expect(check('evaluating', 'passed', 'teacher', s).ok).toBe(true);
    });

    it('checks alone pass only an "automatic" step', () => {
      expect(check('evaluating', 'passed', 'system', automatic).ok).toBe(true);
      for (const s of [teacher, peers, aiAuto, noAiTest]) {
        expect(check('evaluating', 'passed', 'system', s)).toMatchObject({
          code: 'TRANSITION_NOT_ALLOWED',
        });
      }
    });

    it('peers pass and request changes only on peer-reviewed steps', () => {
      expect(check('evaluating', 'passed', 'peer', peers).ok).toBe(true);
      expect(check('evaluating', 'changes_requested', 'peer', peers).ok).toBe(true);
      expect(check('evaluating', 'passed', 'peer', teacher).ok).toBe(false);
      expect(check('evaluating', 'changes_requested', 'peer', automatic).ok).toBe(false);
      const peersThenTeacher = step(
        {
          kind: 'combined',
          all: [
            { kind: 'peers', requiredApprovals: 2, teacherFallbackHours: 72 },
            { kind: 'teacher', requireChecksFirst: true },
          ],
        },
        'graded',
        'graded_hint' as never,
      );
      expect(check('evaluating', 'passed', 'peer', peersThenTeacher)).toMatchObject({
        code: 'TRANSITION_NOT_ALLOWED',
      });
    });

    it('AI passes only practice steps with ai_auto, when the institution allows it', () => {
      expect(check('evaluating', 'passed', 'ai', aiAuto, true).ok).toBe(true);
      expect(check('evaluating', 'passed', 'ai', aiAuto, false)).toMatchObject({
        reason: expect.stringMatching(/off for this institution/),
      });
      expect(check('evaluating', 'passed', 'ai', automatic, true).ok).toBe(false);
      expect(
        check(
          'evaluating',
          'passed',
          'ai',
          step(aiAuto.passRule, 'graded', 'graded_hint' as never),
          true,
        ).ok,
      ).toBe(false);
      expect(check('evaluating', 'passed', 'ai', noAiTest, true).ok).toBe(false);
    });

    it('AI never requests changes or resolves appeals', () => {
      expect(check('evaluating', 'changes_requested', 'ai', aiAuto, true).ok).toBe(false);
      expect(check('under_appeal', 'passed', 'ai', aiAuto, true).ok).toBe(false);
    });
  });
});
