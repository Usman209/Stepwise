import { ruleParts, type StepDefinition, type SubmissionState } from '@stepwise/schema';

/*
 * The canonical submission state machine (Phase 7.0.5), as pure rules.
 *
 *   in_progress → submitted → evaluating
 *   evaluating → passed | changes_requested | failed_checks
 *   changes_requested | failed_checks → submitted (new attempt)
 *   changes_requested | failed_checks → under_appeal   (learner appeals a rejection)
 *   passed → under_appeal                             (teacher disputes a pass)
 *   under_appeal → passed | overridden | changes_requested (teacher only; changes_requested = appeal denied)
 *   overridden: terminal
 */

export type DeciderKind = 'learner' | 'teacher' | 'peer' | 'ai' | 'system';

export const TRANSITIONS: Readonly<
  Record<SubmissionState, Partial<Record<SubmissionState, readonly DeciderKind[]>>>
> = {
  in_progress: { submitted: ['learner'] },
  submitted: { evaluating: ['system'] },
  evaluating: {
    passed: ['system', 'teacher', 'peer', 'ai'],
    changes_requested: ['teacher', 'peer'],
    failed_checks: ['system'],
  },
  failed_checks: { submitted: ['learner'], under_appeal: ['learner'] },
  changes_requested: { submitted: ['learner'], under_appeal: ['learner'] },
  passed: { under_appeal: ['teacher'] },
  under_appeal: { passed: ['teacher'], overridden: ['teacher'], changes_requested: ['teacher'] },
  overridden: {},
};

export interface TransitionContext {
  from: SubmissionState;
  to: SubmissionState;
  by: DeciderKind;
  step: Pick<StepDefinition, 'type' | 'aiMode' | 'passRule'>;
  tenantAiAutoPassAllowed: boolean;
}

export type TransitionVerdict =
  | { ok: true }
  /** No such edge in the state machine. */
  | { ok: false; code: 'ILLEGAL_TRANSITION' }
  /** The edge exists, but this kind of decider may not take it for this step. */
  | { ok: false; code: 'TRANSITION_NOT_ALLOWED'; reason: string };

const notAllowed = (reason: string): TransitionVerdict => ({
  ok: false,
  code: 'TRANSITION_NOT_ALLOWED',
  reason,
});

/** Whether `by` may move a submission `from` → `to` on this step. Identity checks happen in the service. */
export function checkTransition(ctx: TransitionContext): TransitionVerdict {
  const allowed = TRANSITIONS[ctx.from][ctx.to];
  if (!allowed) return { ok: false, code: 'ILLEGAL_TRANSITION' };
  if (!allowed.includes(ctx.by)) return notAllowed(`${ctx.by} cannot move ${ctx.from} → ${ctx.to}`);

  const kinds = new Set(ruleParts(ctx.step.passRule).map((p) => p.kind));
  const teacherFinal = kinds.has('teacher') || ctx.step.type === 'no_ai_test';

  if (ctx.from === 'evaluating' && ctx.to === 'passed') {
    switch (ctx.by) {
      case 'teacher':
        return { ok: true }; // the teacher is always in control
      case 'system':
        return ctx.step.passRule.kind === 'automatic'
          ? { ok: true }
          : notAllowed('Only an "automatic" pass rule lets checks alone pass a step');
      case 'peer':
        if (!kinds.has('peers')) return notAllowed('This step is not peer-reviewed');
        return teacherFinal
          ? notAllowed('A teacher gives the final pass on this step')
          : { ok: true };
      case 'ai':
        if (!kinds.has('ai_auto')) return notAllowed('This step does not allow AI auto-pass');
        if (ctx.step.type !== 'practice' || ctx.step.aiMode !== 'practice_full') {
          return notAllowed('AI auto-pass is for practice steps with full AI only');
        }
        if (!ctx.tenantAiAutoPassAllowed)
          return notAllowed('AI auto-pass is off for this institution');
        return teacherFinal || kinds.has('peers')
          ? notAllowed('A person gives the final pass on this step')
          : { ok: true };
    }
  }
  if (
    ctx.from === 'evaluating' &&
    ctx.to === 'changes_requested' &&
    ctx.by === 'peer' &&
    !kinds.has('peers')
  ) {
    return notAllowed('This step is not peer-reviewed');
  }
  return { ok: true };
}

/** Every (from, to, by) the machine accepts in principle (before step rules). */
export function legalEdges(): { from: SubmissionState; to: SubmissionState; by: DeciderKind }[] {
  return Object.entries(TRANSITIONS).flatMap(([from, tos]) =>
    Object.entries(tos).flatMap(([to, bys]) =>
      (bys ?? []).map((by) => ({ from: from as SubmissionState, to: to as SubmissionState, by })),
    ),
  );
}
