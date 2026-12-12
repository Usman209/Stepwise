import type { CheckConfig, Snapshot } from '@stepwise/schema';

/*
 * One engine per check kind (multiple_choice, link, github_repo, ...), registered in Phase 7c.
 * Engines judge the frozen snapshot, never live state, and must be deterministic for the same
 * snapshot + config so check runs are safe to retry. AlwaysPassCheckEngine is for tests.
 */

/** Tenant settings a check may depend on. */
export interface TenantCheckConfig {
  tenantId: string | null;
  aiAutoPassAllowed: boolean;
}

export interface CheckContext<C extends CheckConfig = CheckConfig> {
  submissionSnapshot: Snapshot;
  stepConfig: C;
  tenantConfig: TenantCheckConfig;
  /** When the learner started the step (GitHub checks compare push time to it). */
  stepStartedAt?: Date;
}

export type CheckStatus = 'pass' | 'fail' | 'error';

export interface CheckResult {
  /** error = the check could not run (e.g. GitHub down); never counts as a fail. */
  status: CheckStatus;
  /** Machine-readable detail stored on the check run. No secrets, no response bodies. */
  evidence: Record<string, unknown>;
  /** Learner-facing, specific ("/health returned 404, expected 200"). */
  message?: string;
}

export interface CheckEngine<C extends CheckConfig = CheckConfig> {
  readonly kind: C['type'] | (string & {});
  run(ctx: CheckContext<C>): Promise<CheckResult>;
}

/** Nest injection token for the list of engines. */
export const CHECK_ENGINES = Symbol('CHECK_ENGINES');

/** The snapshot item the check targets, if the learner handed it in. */
export function snapshotItemFor(ctx: CheckContext) {
  return ctx.submissionSnapshot.items.find((i) => i.handInId === ctx.stepConfig.handInId);
}
