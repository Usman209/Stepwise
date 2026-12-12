import type { CheckContext, CheckEngine, CheckResult } from './check-engine';
import { snapshotItemFor } from './check-engine';

/** Test CheckEngine: passes every check and records what it looked at. */
export class AlwaysPassCheckEngine implements CheckEngine {
  readonly runs: CheckContext[] = [];

  constructor(readonly kind: string = 'fake') {}

  async run(ctx: CheckContext): Promise<CheckResult> {
    this.runs.push(ctx);
    return {
      status: 'pass',
      evidence: {
        engine: 'always-pass',
        handInId: ctx.stepConfig.handInId,
        handedIn: snapshotItemFor(ctx) !== undefined,
      },
      message: 'Passed (test engine).',
    };
  }
}
