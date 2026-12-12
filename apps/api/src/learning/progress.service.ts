import { HttpStatus, Injectable } from '@nestjs/common';
import { AiMode, CheckType, Locale, Prisma, StepProgress } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import type { LText } from '../common/i18n/ltext';
import { CheckOutcome, effectiveAiMode, hintLimit, stateAfterCheck } from './learning-policy';

export interface AuthoredHint {
  level: number;
  text: LText;
}

/** Everything the learner engine needs about one step for one learner, loaded with the progress row locked. */
export interface StepContext {
  progress: StepProgress;
  enrollment: {
    id: string;
    userId: string;
    status: string;
    trackId: string;
    cohortId: string | null;
  };
  step: {
    id: string;
    title: LText;
    task: LText;
    plantedProblems: { title: LText; symptom: LText }[];
    hints: AuthoredHint[];
    maxHints: number;
    aiMode: AiMode | null;
    checkType: CheckType;
    checkConfig: unknown;
    solutionMarkers: string[];
  };
  mode: AiMode;
  hintLimit: number;
  locale: Locale;
}

@Injectable()
export class ProgressService {
  constructor(private readonly prisma: PrismaService) {}

  /** Loads the enrollment if it belongs to the user. Someone else's enrollment is a 404, not a 403. */
  async ownEnrollment(
    enrollmentId: string,
    user: AuthUser,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const e = await db.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { id: true, userId: true, status: true, trackId: true, cohortId: true },
    });
    if (!e || e.userId !== user.id) throw AppException.notFound();
    return e;
  }

  /**
   * Locks the learner's progress row for this step (SELECT ... FOR UPDATE) so concurrent hint,
   * attempt and check requests are serialized: counters and limits can't be raced past.
   */
  async lockContext(
    tx: Prisma.TransactionClient,
    enrollmentId: string,
    stepId: string,
    user: AuthUser,
    { requireActive = true } = {},
  ): Promise<StepContext> {
    const enrollment = await this.ownEnrollment(enrollmentId, user, tx);
    if (requireActive && enrollment.status === 'withdrawn') {
      throw new AppException('ENROLLMENT_NOT_ACTIVE', HttpStatus.CONFLICT);
    }
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM step_progress
      WHERE "enrollmentId" = ${enrollmentId}::uuid AND "stepId" = ${stepId}::uuid
      FOR UPDATE`;
    if (!locked.length) throw AppException.notFound();
    return this.buildContext(tx, locked[0].id, enrollment, user.id);
  }

  async readContext(enrollmentId: string, stepId: string, user: AuthUser): Promise<StepContext> {
    const enrollment = await this.ownEnrollment(enrollmentId, user);
    const p = await this.prisma.stepProgress.findUnique({
      where: { enrollmentId_stepId: { enrollmentId, stepId } },
      select: { id: true },
    });
    if (!p) throw AppException.notFound();
    return this.buildContext(this.prisma, p.id, enrollment, user.id);
  }

  private async buildContext(
    db: Prisma.TransactionClient,
    progressId: string,
    enrollment: StepContext['enrollment'],
    userId: string,
  ): Promise<StepContext> {
    const progress = await db.stepProgress.findUniqueOrThrow({
      where: { id: progressId },
      include: {
        step: { include: { project: { select: { track: { select: { defaultAiMode: true } } } } } },
      },
    });
    const cohort = enrollment.cohortId
      ? await db.cohort.findUnique({
          where: { id: enrollment.cohortId },
          select: { aiModeOverrides: true },
        })
      : null;
    const override =
      (cohort?.aiModeOverrides as Record<string, AiMode> | undefined)?.[progress.stepId] ?? null;
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { locale: true },
    });
    const s = progress.step;
    const hints = ((s.hints as unknown as AuthoredHint[]) ?? [])
      .slice()
      .sort((a, b) => a.level - b.level);
    const { step: _step, ...row } = progress;
    return {
      progress: row,
      enrollment,
      step: {
        id: s.id,
        title: s.title as unknown as LText,
        task: s.task as unknown as LText,
        plantedProblems: s.plantedProblems as unknown as StepContext['step']['plantedProblems'],
        hints,
        maxHints: s.maxHints,
        aiMode: s.aiMode,
        checkType: s.checkType,
        checkConfig: s.checkConfig,
        solutionMarkers: s.solutionMarkers,
      },
      mode: effectiveAiMode(s.checkType, s.aiMode, s.project.track.defaultAiMode, override),
      hintLimit: hintLimit(s.checkType, s.maxHints, hints.length),
      locale: user.locale,
    };
  }

  /**
   * Applies a finished check (or review) to the step. On pass, unlocks the next step,
   * or completes the enrollment when this was the last one. Caller holds the row lock.
   */
  async applyCheckOutcome(tx: Prisma.TransactionClient, progressId: string, outcome: CheckOutcome) {
    const { state, failedCheck } = stateAfterCheck(outcome);
    const now = new Date();
    const p = await tx.stepProgress.update({
      where: { id: progressId },
      data: {
        state,
        lastActivityAt: now,
        ...(failedCheck ? { failedChecks: { increment: 1 } } : {}),
        ...(state === 'passed' ? { passedAt: now } : {}),
      },
      select: { enrollmentId: true, sequence: true },
    });
    if (state !== 'passed') return;

    const next = await tx.stepProgress.updateMany({
      where: { enrollmentId: p.enrollmentId, sequence: p.sequence + 1, state: 'locked' },
      data: { state: 'available' },
    });
    if (next.count) return;
    const remaining = await tx.stepProgress.count({
      where: { enrollmentId: p.enrollmentId, state: { not: 'passed' } },
    });
    if (remaining === 0) {
      await tx.enrollment.updateMany({
        where: { id: p.enrollmentId, status: 'active' },
        data: { status: 'completed', completedAt: now },
      });
    }
  }
}
