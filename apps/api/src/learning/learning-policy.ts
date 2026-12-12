import { AiMode, CheckType, StepState } from '../generated/prisma/client';
import type { ErrorCode } from '../common/i18n/messages';

/*
 * Learner step rules as pure functions (no database), so every gate is unit tested.
 *
 *   locked → available        previous step passed (or first step)
 *   available → attempted     learner logs an attempt (try-first)
 *   attempted → checking      check run started / evidence submitted
 *   checking → passed         check passed / review approved
 *   checking → attempted      check failed / changes requested
 */

export type Denied = { ok: false; code: ErrorCode };
export type Allowed<T = object> = { ok: true } & T;

/** Individual no-AI tests are always AI-free, whatever the step or track says. */
export function effectiveAiMode(
  checkType: CheckType,
  stepMode: AiMode | null,
  trackDefault: AiMode,
  cohortOverride: AiMode | null = null,
): AiMode {
  if (checkType === 'no_ai_test') return 'no_ai';
  return cohortOverride ?? stepMode ?? trackDefault;
}

/** Hints available = the authored ladder, capped by maxHints. No-AI tests get none. */
export function hintLimit(checkType: CheckType, maxHints: number, authoredHints: number): number {
  if (checkType === 'no_ai_test') return 0;
  return Math.max(0, Math.min(maxHints, authoredHints));
}

export function canAttempt(state: StepState): Allowed | Denied {
  if (state === 'locked') return { ok: false, code: 'STEP_LOCKED' };
  if (state === 'passed') return { ok: false, code: 'STEP_ALREADY_PASSED' };
  return { ok: true };
}

export function stateAfterAttempt(state: StepState): StepState {
  return state === 'available' ? 'attempted' : state;
}

export interface HintContext {
  state: StepState;
  mode: AiMode;
  attemptCount: number;
  hintsUsed: number;
  limit: number;
}

/** Returns the 1-based position on the authored ladder that the next hint will use. */
export function canRequestHint(c: HintContext): Allowed<{ next: number }> | Denied {
  if (c.state === 'locked') return { ok: false, code: 'STEP_LOCKED' };
  if (c.state === 'passed') return { ok: false, code: 'STEP_ALREADY_PASSED' };
  if (c.mode === 'no_ai') return { ok: false, code: 'AI_DISABLED' };
  if (c.attemptCount === 0) return { ok: false, code: 'HINTS_LOCKED_TRY_FIRST' };
  if (c.hintsUsed >= c.limit) return { ok: false, code: 'HINT_LIMIT_REACHED' };
  return { ok: true, next: c.hintsUsed + 1 };
}

/** Free-form mentor chat exists only when the teacher chose full AI for this step. */
export function canChat(state: StepState, mode: AiMode, attemptCount: number): Allowed | Denied {
  if (state === 'locked') return { ok: false, code: 'STEP_LOCKED' };
  if (mode !== 'full_ai') return { ok: false, code: 'AI_MODE_NOT_ALLOWED' };
  if (attemptCount === 0) return { ok: false, code: 'HINTS_LOCKED_TRY_FIRST' };
  return { ok: true };
}

const AUTOMATED: CheckType[] = ['quiz', 'url', 'github'];
const REVIEWED: CheckType[] = ['evidence', 'no_ai_test'];

export const isAutomatedCheck = (t: CheckType) => AUTOMATED.includes(t);
export const isReviewedCheck = (t: CheckType) => REVIEWED.includes(t);

/** Shared by automated checks and evidence submissions: try first, one check at a time. */
export function canStartCheck(
  state: StepState,
  attemptCount: number,
  checkType: CheckType,
  via: 'check' | 'submission',
): Allowed | Denied {
  if (state === 'locked') return { ok: false, code: 'STEP_LOCKED' };
  if (state === 'passed') return { ok: false, code: 'STEP_ALREADY_PASSED' };
  if (state === 'checking') return { ok: false, code: 'CHECK_IN_PROGRESS' };
  const fits = via === 'check' ? isAutomatedCheck(checkType) : isReviewedCheck(checkType);
  if (!fits) return { ok: false, code: 'CHECK_TYPE_MISMATCH' };
  if (attemptCount === 0) return { ok: false, code: 'ATTEMPT_REQUIRED' };
  return { ok: true };
}

export type CheckOutcome = 'passed' | 'failed' | 'error';

/** Where a step goes after a check finishes. Infrastructure errors don't count against the learner. */
export function stateAfterCheck(outcome: CheckOutcome): {
  state: StepState;
  failedCheck: boolean;
} {
  if (outcome === 'passed') return { state: 'passed', failedCheck: false };
  return { state: 'attempted', failedCheck: outcome === 'failed' };
}

/** "Why" and quiz explanations are revealed only after the step is passed. */
export const revealsWhy = (state: StepState) => state === 'passed';

/** Minimum effort for an attempt to count (and unlock hints): a real sentence, or pasted output. */
export const ATTEMPT_MIN_CHARS = 30;
export const ATTEMPT_MIN_OUTPUT_CHARS = 10;

export function isSubstantialAttempt(description: string, output?: string | null): boolean {
  return (
    description.trim().length >= ATTEMPT_MIN_CHARS ||
    (output?.trim().length ?? 0) >= ATTEMPT_MIN_OUTPUT_CHARS
  );
}
