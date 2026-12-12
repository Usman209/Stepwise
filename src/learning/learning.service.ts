import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { ContentAccessService } from '../content/content-access.service';
import { treeInclude } from '../content/content-views';
import { sanitizeLearnerText } from '../ai-mentor/guardrails';
import { AttemptDto, SubmissionDto } from './dto/learning.dto';
import {
  canAttempt,
  canStartCheck,
  stateAfterAttempt,
  ATTEMPT_MIN_CHARS,
  isSubstantialAttempt,
} from './learning-policy';
import { learnerStep } from './learner-views';
import { ProgressService } from './progress.service';

const trackSummary = {
  id: true,
  lineageId: true,
  revision: true,
  title: true,
  summary: true,
  subject: true,
  level: true,
  languages: true,
  defaultAiMode: true,
} satisfies Prisma.TrackSelect;

@Injectable()
export class LearningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly progress: ProgressService,
  ) {}

  /**
   * Enrolls the learner in this published revision. One enrollment per track lineage: enrolling
   * again returns the existing one (still pinned to the revision it started on).
   */
  async enroll(trackId: string, user: AuthUser) {
    const a = await this.access.forTrack(trackId, user);
    if (!a.canView) throw AppException.notFound();
    if (a.track.status !== 'published') {
      throw new AppException('TRACK_NOT_PUBLISHED', HttpStatus.CONFLICT);
    }
    const existing = await this.prisma.enrollment.findUnique({
      where: { userId_lineageId: { userId: user.id, lineageId: a.track.lineageId } },
      select: { id: true },
    });
    if (existing) return { created: false, enrollment: await this.summary(existing.id) };

    const steps = await this.prisma.step.findMany({
      where: { project: { trackId } },
      orderBy: [{ project: { position: 'asc' } }, { position: 'asc' }],
      select: { id: true },
    });
    try {
      const enrollment = await this.prisma.enrollment.create({
        data: {
          userId: user.id,
          trackId,
          lineageId: a.track.lineageId,
          steps: {
            create: steps.map((s, i) => ({
              stepId: s.id,
              sequence: i + 1,
              state: i === 0 ? ('available' as const) : ('locked' as const),
            })),
          },
        },
        select: { id: true },
      });
      return { created: true, enrollment: await this.summary(enrollment.id) };
    } catch (e) {
      // Double-click / two tabs: the unique (user, lineage) index decides; return the winner.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const won = await this.prisma.enrollment.findUniqueOrThrow({
          where: { userId_lineageId: { userId: user.id, lineageId: a.track.lineageId } },
          select: { id: true },
        });
        return { created: false, enrollment: await this.summary(won.id) };
      }
      throw e;
    }
  }

  private async summary(enrollmentId: string) {
    const e = await this.prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: {
        id: true,
        status: true,
        createdAt: true,
        completedAt: true,
        track: { select: trackSummary },
        steps: { select: { state: true, stepId: true, sequence: true } },
      },
    });
    const { steps, ...rest } = e;
    const ordered = steps.sort((a, b) => a.sequence - b.sequence);
    const current = ordered.find((s) => s.state !== 'passed' && s.state !== 'locked');
    return {
      ...rest,
      progress: {
        total: steps.length,
        passed: steps.filter((s) => s.state === 'passed').length,
        currentStepId: current?.stepId ?? null,
      },
    };
  }

  async listMine(user: AuthUser) {
    const rows = await this.prisma.enrollment.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
      take: 100,
    });
    return Promise.all(rows.map((r) => this.summary(r.id)));
  }

  /** The track outline with this learner's state on every step. */
  async get(enrollmentId: string, user: AuthUser) {
    const e = await this.progress.ownEnrollment(enrollmentId, user);
    const [base, track, progress, cohort, member] = await Promise.all([
      this.summary(e.id),
      this.prisma.track.findUniqueOrThrow({ where: { id: e.trackId }, include: treeInclude }),
      this.prisma.stepProgress.findMany({
        where: { enrollmentId: e.id },
        select: { stepId: true, state: true, attemptCount: true, hintsUsed: true, passedAt: true },
      }),
      e.cohortId
        ? this.prisma.cohort.findUnique({
            where: { id: e.cohortId },
            select: { id: true, name: true },
          })
        : null,
      this.prisma.groupMember.findUnique({
        where: { enrollmentId: e.id },
        select: {
          group: {
            select: {
              id: true,
              name: true,
              externalChatUrl: true,
              members: {
                select: {
                  enrollmentId: true,
                  enrollment: { select: { user: { select: { displayName: true } } } },
                },
              },
              roles: { where: { enrollmentId: e.id }, select: { projectId: true, role: true } },
            },
          },
        },
      }),
    ]);
    const byStep = new Map(progress.map((p) => [p.stepId, p]));
    const g = member?.group;
    return {
      ...base,
      cohort,
      group: g
        ? {
            id: g.id,
            name: g.name,
            externalChatUrl: g.externalChatUrl,
            members: g.members.map((m) => ({
              displayName: m.enrollment.user.displayName,
              me: m.enrollmentId === e.id,
            })),
            myRoles: g.roles,
          }
        : null,
      projects: track.projects.map((p) => ({
        id: p.id,
        title: p.title,
        goal: p.goal,
        steps: p.steps.map((s) => {
          const pr = byStep.get(s.id);
          return {
            id: s.id,
            title: s.title,
            toolLevel: s.toolLevel,
            checkType: s.checkType,
            estimatedMinutes: s.estimatedMinutes,
            state: pr?.state ?? 'locked',
            attemptCount: pr?.attemptCount ?? 0,
            hintsUsed: pr?.hintsUsed ?? 0,
          };
        }),
      })),
    };
  }

  /** One step as the learner sees it now, plus their own evidence trail for it. */
  async getStep(enrollmentId: string, stepId: string, user: AuthUser) {
    const ctx = await this.progress.readContext(enrollmentId, stepId, user);
    const p = ctx.progress;
    const [step, total, neighbours, hints, attempts, lastRun, submission] = await Promise.all([
      this.prisma.step.findUniqueOrThrow({ where: { id: stepId } }),
      this.prisma.stepProgress.count({ where: { enrollmentId } }),
      this.prisma.stepProgress.findMany({
        where: { enrollmentId, sequence: { in: [p.sequence - 1, p.sequence + 1] } },
        select: { stepId: true, sequence: true, state: true },
      }),
      this.prisma.hintRequest.findMany({
        where: { progressId: p.id },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          level: true,
          shown: true,
          source: true,
          learnerQuestion: true,
          createdAt: true,
        },
      }),
      this.prisma.attempt.findMany({
        where: { progressId: p.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, description: true, artifacts: true, createdAt: true },
      }),
      this.prisma.checkRun.findFirst({
        where: { progressId: p.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, result: true, createdAt: true, finishedAt: true },
      }),
      this.prisma.submission.findFirst({
        where: { progressId: p.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          body: true,
          url: true,
          status: true,
          createdAt: true,
          reviewedAt: true,
        },
      }),
    ]);
    const prev = neighbours.find((n) => n.sequence === p.sequence - 1);
    const next = neighbours.find((n) => n.sequence === p.sequence + 1);
    return {
      enrollmentId,
      position: { sequence: p.sequence, total },
      prevStepId: prev?.stepId ?? null,
      nextStepId: next?.stepId ?? null,
      step: learnerStep(step, p.state),
      aiMode: ctx.mode,
      progress: {
        state: p.state,
        attemptCount: p.attemptCount,
        hintsUsed: p.hintsUsed,
        hintLimit: ctx.hintLimit,
        failedChecks: p.failedChecks,
        passedAt: p.passedAt,
        timedStartedAt: p.timedStartedAt,
      },
      hints,
      attempts,
      lastCheck: lastRun,
      submission,
    };
  }

  /** Try-first evidence. Secrets and personal data are scrubbed before storing. */
  async logAttempt(enrollmentId: string, stepId: string, dto: AttemptDto, user: AuthUser) {
    if (!isSubstantialAttempt(dto.description, dto.output)) {
      throw new AppException('ATTEMPT_TOO_SHORT', HttpStatus.UNPROCESSABLE_ENTITY, {
        minChars: ATTEMPT_MIN_CHARS,
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.progress.lockContext(tx, enrollmentId, stepId, user);
      const ok = canAttempt(ctx.progress.state);
      if (!ok.ok) throw new AppException(ok.code, HttpStatus.CONFLICT);
      const attempt = await tx.attempt.create({
        data: {
          progressId: ctx.progress.id,
          description: sanitizeLearnerText(dto.description, 4000),
          artifacts: dto.output ? { output: sanitizeLearnerText(dto.output, 4000) } : {},
        },
        select: { id: true, description: true, artifacts: true, createdAt: true },
      });
      const p = await tx.stepProgress.update({
        where: { id: ctx.progress.id },
        data: {
          attemptCount: { increment: 1 },
          state: stateAfterAttempt(ctx.progress.state),
          lastActivityAt: new Date(),
        },
        select: { state: true, attemptCount: true },
      });
      return { attempt, progress: p };
    });
  }

  /**
   * No-AI test: starts the timed window once. The time taken is recorded with the submission
   * for the teacher; going over is shown, never treated as cheating.
   */
  async startTimer(enrollmentId: string, stepId: string, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.progress.lockContext(tx, enrollmentId, stepId, user);
      if (ctx.step.checkType !== 'no_ai_test') {
        throw new AppException('CHECK_TYPE_MISMATCH', HttpStatus.CONFLICT);
      }
      const ok = canAttempt(ctx.progress.state);
      if (!ok.ok) throw new AppException(ok.code, HttpStatus.CONFLICT);
      const startedAt = ctx.progress.timedStartedAt ?? new Date();
      if (!ctx.progress.timedStartedAt) {
        await tx.stepProgress.update({
          where: { id: ctx.progress.id },
          data: { timedStartedAt: startedAt, lastActivityAt: startedAt },
        });
      }
      const minutes = (ctx.step.checkConfig as { timeLimitMinutes: number }).timeLimitMinutes;
      return {
        startedAt,
        deadline: new Date(startedAt.getTime() + minutes * 60_000),
        timeLimitMinutes: minutes,
      };
    });
  }

  /** Evidence and no-AI tests go to a teacher (or peer) for review. */
  async submit(enrollmentId: string, stepId: string, dto: SubmissionDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.progress.lockContext(tx, enrollmentId, stepId, user);
      const ok = canStartCheck(
        ctx.progress.state,
        ctx.progress.attemptCount,
        ctx.step.checkType,
        'submission',
      );
      if (!ok.ok) throw new AppException(ok.code, HttpStatus.CONFLICT);
      const timed = ctx.step.checkType === 'no_ai_test';
      if (timed && !ctx.progress.timedStartedAt) {
        throw new AppException('TIMER_REQUIRED', HttpStatus.CONFLICT);
      }
      const submission = await tx.submission.create({
        data: {
          progressId: ctx.progress.id,
          body: sanitizeLearnerText(dto.body, 8000),
          url: dto.url?.trim() || null,
          elapsedSec: timed
            ? Math.round((Date.now() - ctx.progress.timedStartedAt!.getTime()) / 1000)
            : null,
        },
        select: {
          id: true,
          body: true,
          url: true,
          status: true,
          elapsedSec: true,
          createdAt: true,
        },
      });
      await tx.stepProgress.update({
        where: { id: ctx.progress.id },
        data: { state: 'checking', lastActivityAt: new Date() },
      });
      return submission;
    });
  }
}
