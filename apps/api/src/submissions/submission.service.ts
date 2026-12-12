import { HttpStatus, Injectable } from '@nestjs/common';
import {
  parseRubric,
  parseStep,
  Snapshot,
  type StepDefinition,
  type SubmissionState,
} from '@stepwise/schema';
import { Prisma } from '../generated/prisma/client';
import { AppException } from '../common/errors/app.exception';
import type { ErrorCode } from '../common/i18n/messages';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { TenantTx } from '../prisma/tenant';
import { checkTransition, type DeciderKind } from './submission-machine';

/** Who is acting. People are identified; system and AI carry what produced the decision. */
export type Actor =
  | { kind: 'learner' | 'teacher' | 'peer'; userId: string }
  | { kind: 'ai'; model: string; promptVersion: string }
  | { kind: 'system'; job: string };

export interface TransitionInput {
  /** Tenant the caller works in (null = self-learner / platform). Rows outside it are invisible. */
  tenantId: string | null;
  submissionId: string;
  to: SubmissionState;
  actor: Actor;
  /** Required for people's decisions and appeals. */
  reason?: string;
  /** Required when handing in (→ submitted): the frozen snapshot of this attempt. */
  snapshot?: unknown;
  /** { [criterionId]: points } against the pinned rubric version. */
  rubricScores?: Record<string, number>;
  /** Optimistic check: fail if the submission is no longer in this state. */
  expectedState?: SubmissionState;
  requestId?: string;
}

const TEACHER_ROLES = ['teacher', 'author', 'inst_admin'] as const;

function fail(code: ErrorCode, status: HttpStatus, details?: Record<string, unknown>): never {
  throw new AppException(code, status, details);
}

/**
 * Owns every submission state change. Each transition, in one tenant-scoped transaction:
 * checks the state machine and the actor's right to decide, updates the state (guarded against
 * concurrent changes), adds an attempt when work is handed in, and writes a decision and an audit entry.
 * Repeating the same transition by the same actor returns the original decision (safe to retry).
 */
@Injectable()
export class SubmissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Starts (or returns) the learner's submission for a published step version. Pins the rubric version. */
  async start(input: {
    tenantId: string | null;
    learnerId: string;
    stepVersionId: string;
    requestId?: string;
  }) {
    return this.prisma.withTenant(input.tenantId, async (tx) => {
      const existing = await tx.stepSubmission.findUnique({
        where: {
          learnerId_stepVersionId: {
            learnerId: input.learnerId,
            stepVersionId: input.stepVersionId,
          },
        },
      });
      if (existing) return existing;

      const version = await tx.stepVersion.findUnique({ where: { id: input.stepVersionId } });
      if (!version?.publishedAt)
        fail('NOT_FOUND', HttpStatus.NOT_FOUND, { stepVersionId: input.stepVersionId });
      const step = parseStep(version.definition);
      const rubricVersion = step.rubricId
        ? await tx.rubricVersion.findFirst({
            where: { rubricId: step.rubricId },
            orderBy: { version: 'desc' },
          })
        : null;
      if (step.rubricId && !rubricVersion)
        fail('NOT_FOUND', HttpStatus.NOT_FOUND, { rubricId: step.rubricId });

      const created = await tx.stepSubmission.create({
        data: {
          tenantId: input.tenantId,
          learnerId: input.learnerId,
          stepVersionId: version.id,
          rubricVersionId: rubricVersion?.id ?? null,
        },
      });
      await this.audit.log(
        {
          actorId: input.learnerId,
          action: 'submission.started',
          subjectType: 'step_submission',
          subjectId: created.id,
          tenantId: input.tenantId,
          after: {
            state: created.state,
            stepVersionId: version.id,
            rubricVersionId: created.rubricVersionId,
          },
          requestId: input.requestId,
        },
        tx,
      );
      return created;
    });
  }

  async transition(input: TransitionInput) {
    return this.prisma.withTenant(input.tenantId, async (tx) => {
      const sub = await tx.stepSubmission.findUnique({
        where: { id: input.submissionId },
        include: { stepVersion: true, rubricVersion: true },
      });
      if (!sub) fail('NOT_FOUND', HttpStatus.NOT_FOUND);

      const actorId = 'userId' in input.actor ? input.actor.userId : null;
      const replay = await this.replayed(tx, sub.id, sub.state, input, actorId);
      if (replay) return { submission: sub, decision: replay, replayed: true as const };

      if (input.expectedState && input.expectedState !== sub.state) {
        fail('SUBMISSION_STATE_CHANGED', HttpStatus.CONFLICT, { state: sub.state });
      }

      const step = parseStep(sub.stepVersion.definition);
      const tenantAiAutoPassAllowed = sub.tenantId
        ? ((
            await tx.institution.findUnique({
              where: { id: sub.tenantId },
              select: { aiAutoPassAllowed: true },
            })
          )?.aiAutoPassAllowed ?? false)
        : false;
      const verdict = checkTransition({
        from: sub.state,
        to: input.to,
        by: input.actor.kind,
        step,
        tenantAiAutoPassAllowed,
      });
      if (!verdict.ok) {
        if (verdict.code === 'ILLEGAL_TRANSITION') {
          fail('ILLEGAL_TRANSITION', HttpStatus.CONFLICT, { from: sub.state, to: input.to });
        }
        fail('TRANSITION_NOT_ALLOWED', HttpStatus.FORBIDDEN, { reason: verdict.reason });
      }
      await this.authorize(tx, input.actor, sub);

      const reason = this.reasonFor(input);
      const scores = this.validateScores(input, sub.rubricVersion?.definition);

      // Handing in creates a new attempt; earlier attempts are never overwritten.
      let attemptNo = sub.attemptCount;
      let snapshot: Snapshot | undefined;
      if (input.to === 'submitted') {
        snapshot = this.validateSnapshot(input.snapshot, step);
        attemptNo = sub.attemptCount + 1;
      }

      const updated = await tx.stepSubmission.updateMany({
        where: { id: sub.id, state: sub.state },
        data: {
          state: input.to,
          ...(snapshot ? { snapshot: snapshot, attemptCount: attemptNo } : {}),
        },
      });
      if (updated.count !== 1) fail('SUBMISSION_STATE_CHANGED', HttpStatus.CONFLICT);

      if (snapshot) {
        await tx.submissionAttempt.create({
          data: {
            submissionId: sub.id,
            attemptNo,
            snapshot: snapshot,
            state: input.to,
          },
        });
      } else if (attemptNo > 0) {
        await tx.submissionAttempt.updateMany({
          where: { submissionId: sub.id, attemptNo },
          data: { state: input.to },
        });
      }

      const decision = await tx.decision.create({
        data: {
          submissionId: sub.id,
          attemptNo: attemptNo || null,
          fromState: sub.state,
          toState: input.to,
          decidedByKind: input.actor.kind,
          decidedById: actorId,
          rubricScores: scores ?? undefined,
          reason,
          aiModel: input.actor.kind === 'ai' ? input.actor.model : null,
          aiPromptVersion: input.actor.kind === 'ai' ? input.actor.promptVersion : null,
        },
      });
      await this.audit.log(
        {
          actorId,
          action: 'submission.transition',
          subjectType: 'step_submission',
          subjectId: sub.id,
          tenantId: sub.tenantId,
          before: { state: sub.state },
          after: { state: input.to },
          meta: {
            decisionId: decision.id,
            decidedByKind: input.actor.kind,
            attemptNo,
            ...(input.actor.kind === 'system' ? { job: input.actor.job } : {}),
          },
          requestId: input.requestId,
        },
        tx,
      );

      const submission = await tx.stepSubmission.findUniqueOrThrow({ where: { id: sub.id } });
      return { submission, decision, replayed: false as const };
    });
  }

  /** The same actor repeating the transition that produced the current state: return that decision. */
  private async replayed(
    tx: TenantTx,
    submissionId: string,
    state: SubmissionState,
    input: TransitionInput,
    actorId: string | null,
  ) {
    if (state !== input.to) return null;
    const last = await tx.decision.findFirst({
      where: { submissionId },
      orderBy: { createdAt: 'desc' },
    });
    if (
      !last ||
      last.toState !== input.to ||
      last.decidedByKind !== input.actor.kind ||
      last.decidedById !== actorId
    ) {
      return null;
    }
    return last;
  }

  /** Identity rules: the owner hands in and appeals; teachers and peers belong to the tenant. */
  private async authorize(
    tx: TenantTx,
    actor: Actor,
    sub: { learnerId: string; tenantId: string | null },
  ) {
    if (actor.kind === 'learner') {
      if (actor.userId !== sub.learnerId)
        fail('FORBIDDEN', HttpStatus.FORBIDDEN, { reason: 'not your submission' });
      return;
    }
    if (actor.kind === 'teacher') {
      const ok = sub.tenantId
        ? await tx.membership.count({
            where: {
              userId: actor.userId,
              institutionId: sub.tenantId,
              role: { in: [...TEACHER_ROLES] },
            },
          })
        : await tx.user.count({
            where: { id: actor.userId, isPlatformAdmin: true, deletedAt: null },
          });
      if (!ok) fail('FORBIDDEN', HttpStatus.FORBIDDEN, { reason: 'not a teacher here' });
      return;
    }
    if (actor.kind === 'peer') {
      // Phase 7b narrows this to assigned reviewers; for now: another learner in the same institution.
      if (actor.userId === sub.learnerId)
        fail('FORBIDDEN', HttpStatus.FORBIDDEN, { reason: 'cannot review your own work' });
      const ok =
        sub.tenantId &&
        (await tx.membership.count({
          where: { userId: actor.userId, institutionId: sub.tenantId, role: 'learner' },
        }));
      if (!ok) fail('FORBIDDEN', HttpStatus.FORBIDDEN, { reason: 'not a peer here' });
    }
  }

  private reasonFor(input: TransitionInput): string {
    const given = input.reason?.trim();
    const byPerson: DeciderKind[] = ['teacher', 'peer', 'ai'];
    const appeal = input.to === 'under_appeal';
    if (!given && (byPerson.includes(input.actor.kind) || appeal)) {
      fail('REASON_REQUIRED', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    if (given && given.length > 4000)
      fail('VALIDATION_FAILED', HttpStatus.UNPROCESSABLE_ENTITY, { field: 'reason' });
    if (given) return given;
    if (input.actor.kind === 'system') return `system: ${input.actor.job}`;
    return input.to === 'submitted' ? 'handed in' : input.to;
  }

  /** The snapshot must be valid and match the step's hand-ins (type, and every required one present). */
  private validateSnapshot(raw: unknown, step: StepDefinition): Snapshot {
    const parsed = Snapshot.safeParse(raw);
    if (!parsed.success) {
      fail('INVALID_SNAPSHOT', HttpStatus.UNPROCESSABLE_ENTITY, {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    const handIns = new Map(step.handIn.map((h) => [h.id, h]));
    const problems: string[] = [];
    for (const item of parsed.data.items) {
      const h = handIns.get(item.handInId);
      if (!h) problems.push(`unknown hand-in "${item.handInId}"`);
      else if (h.type !== item.type) problems.push(`hand-in "${h.id}" expects ${h.type}`);
    }
    const given = new Set(parsed.data.items.map((i) => i.handInId));
    for (const h of step.handIn)
      if (h.required && !given.has(h.id)) problems.push(`missing required hand-in "${h.id}"`);
    if (problems.length) fail('INVALID_SNAPSHOT', HttpStatus.UNPROCESSABLE_ENTITY, { problems });
    return parsed.data;
  }

  /** Scores must cover every criterion of the pinned rubric, as whole points within 0..maxPoints. */
  private validateScores(
    input: TransitionInput,
    rubricDefinition: unknown,
  ): Prisma.InputJsonValue | null {
    if (!input.rubricScores) return null;
    if (!['teacher', 'peer', 'ai'].includes(input.actor.kind) || rubricDefinition === undefined) {
      fail('INVALID_RUBRIC_SCORES', HttpStatus.UNPROCESSABLE_ENTITY, {
        reason: 'no rubric to score against',
      });
    }
    const rubric = parseRubric(rubricDefinition);
    const criteria = new Map(rubric.criteria.map((c) => [c.id, c.maxPoints]));
    const entries = Object.entries(input.rubricScores);
    const bad = entries
      .filter(
        ([id, pts]) =>
          !criteria.has(id) || !Number.isInteger(pts) || pts < 0 || pts > criteria.get(id)!,
      )
      .map(([id]) => id);
    const missing = [...criteria.keys()].filter((id) => !(id in input.rubricScores!));
    if (bad.length || missing.length) {
      fail('INVALID_RUBRIC_SCORES', HttpStatus.UNPROCESSABLE_ENTITY, { invalid: bad, missing });
    }
    return input.rubricScores;
  }
}
