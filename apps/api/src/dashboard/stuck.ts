import { StepState } from '../generated/prisma/client';

/** Signals that a learner may need help. Shown to teachers as "needs attention", never as a verdict. */
export type StuckReason = 'many_attempts' | 'hints_exhausted' | 'failed_checks' | 'inactive';

export const STUCK_RULES = {
  attempts: 3,
  failedChecks: 2,
  inactiveHours: 48,
};

export function stuckReasons(
  p: {
    state: StepState;
    attemptCount: number;
    hintsUsed: number;
    hintLimit: number;
    failedChecks: number;
    lastActivityAt: Date | null;
  },
  now = new Date(),
  rules = STUCK_RULES,
): StuckReason[] {
  if (p.state !== 'available' && p.state !== 'attempted') return [];
  const reasons: StuckReason[] = [];
  if (p.attemptCount >= rules.attempts) reasons.push('many_attempts');
  if (p.hintLimit > 0 && p.hintsUsed >= p.hintLimit) reasons.push('hints_exhausted');
  if (p.failedChecks >= rules.failedChecks) reasons.push('failed_checks');
  if (
    p.lastActivityAt &&
    now.getTime() - p.lastActivityAt.getTime() > rules.inactiveHours * 3_600_000
  ) {
    reasons.push('inactive');
  }
  return reasons;
}
