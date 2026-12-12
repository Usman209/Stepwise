import { HttpStatus, Injectable } from '@nestjs/common';
import { AssessmentKind } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { ContentAccessService } from '../content/content-access.service';
import { CohortAccessService } from '../cohorts/cohort-access.service';
import { ProgressService } from '../learning/progress.service';
import { validQuizAnswers } from '../learning/dto/learning.dto';
import { gradeQuiz } from '../checks/validators';
import type { QuizConfigDto, QuizQuestionDto } from '../checks/check-configs';
import { SubmitAssessmentDto, UpsertAssessmentDto } from './assessment.dto';
import { summarizeGain } from './gain';

/** Seconds allowed past the deadline before an answer is marked late (slow connections). */
const GRACE_SEC = 60;
const DAY_MS = 86_400_000;

type Questions = QuizQuestionDto[];

/** Questions without answer keys or explanations: the test must stay reusable. */
const publicQuestions = (qs: Questions) =>
  qs.map((q) => ({ prompt: q.prompt, options: q.options }));

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentAccessService,
    private readonly cohorts: CohortAccessService,
    private readonly progress: ProgressService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── staff ─────────────

  async upsert(trackId: string, kind: AssessmentKind, dto: UpsertAssessmentDto, user: AuthUser) {
    const { track } = await this.content.requireEdit(trackId, user);
    dto.questions.forEach((q, i) => {
      if (q.correct.some((c) => c >= q.options.length)) {
        throw new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, {
          field: `questions.${i}.correct`,
          reason: 'out_of_range',
        });
      }
    });
    const existing = await this.prisma.assessment.findUnique({
      where: { lineageId_kind: { lineageId: track.lineageId, kind } },
      select: { id: true, _count: { select: { attempts: true } } },
    });
    // Changing a test someone has already taken would make scores incomparable.
    if (existing && existing._count.attempts > 0) {
      throw new AppException('CONTENT_LOCKED', HttpStatus.CONFLICT, {
        reason: 'assessment_has_attempts',
      });
    }
    const data = {
      title: dto.title as object,
      questions: dto.questions as unknown as object,
      timeLimitMin: dto.timeLimitMin ?? 20,
      delayDays: kind === 'post' ? (dto.delayDays ?? 7) : 0,
    };
    const a = await this.prisma.assessment.upsert({
      where: { lineageId_kind: { lineageId: track.lineageId, kind } },
      create: { ...data, lineageId: track.lineageId, kind, createdById: user.id },
      update: data,
    });
    await this.audit.log({
      actorId: user.id,
      action: 'assessment.saved',
      subjectType: 'assessment',
      subjectId: a.id,
      meta: { kind, questions: dto.questions.length },
    });
    return a;
  }

  async listForTrack(trackId: string, user: AuthUser) {
    const { track } = await this.content.requireEdit(trackId, user);
    return this.prisma.assessment.findMany({
      where: { lineageId: track.lineageId },
      orderBy: { kind: 'asc' },
    });
  }

  async learningGain(cohortId: string, user: AuthUser) {
    await this.cohorts.requireStaff(cohortId, user);
    const rows = await this.prisma.enrollment.findMany({
      where: { cohortId },
      select: {
        assessments: {
          where: { submittedAt: { not: null } },
          select: { score: true, late: true, assessment: { select: { kind: true } } },
        },
      },
    });
    const pairs = rows.map((r) => ({
      pre: r.assessments.find((a) => a.assessment.kind === 'pre')?.score ?? null,
      post: r.assessments.find((a) => a.assessment.kind === 'post')?.score ?? null,
    }));
    const late = rows.reduce((n, r) => n + r.assessments.filter((a) => a.late).length, 0);
    return { ...summarizeGain(pairs), lateSubmissions: late };
  }

  // ───────────── learner ─────────────

  private async enrollmentFor(enrollmentId: string, user: AuthUser) {
    await this.progress.ownEnrollment(enrollmentId, user);
    return this.prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { id: true, lineageId: true, status: true, completedAt: true },
    });
  }

  private opensAt(
    kind: AssessmentKind,
    delayDays: number,
    e: { completedAt: Date | null },
  ): Date | null {
    if (kind === 'pre') return null;
    return e.completedAt ? new Date(e.completedAt.getTime() + delayDays * DAY_MS) : null;
  }

  private isOpen(
    kind: AssessmentKind,
    delayDays: number,
    e: { completedAt: Date | null },
    now = new Date(),
  ) {
    if (kind === 'pre') return e.completedAt === null;
    const at = this.opensAt(kind, delayDays, e);
    return at !== null && at <= now;
  }

  async listForLearner(enrollmentId: string, user: AuthUser) {
    const e = await this.enrollmentFor(enrollmentId, user);
    const tests = await this.prisma.assessment.findMany({
      where: { lineageId: e.lineageId },
      orderBy: { kind: 'asc' },
      select: {
        kind: true,
        title: true,
        timeLimitMin: true,
        delayDays: true,
        attempts: {
          where: { enrollmentId },
          select: { startedAt: true, deadlineAt: true, submittedAt: true, score: true },
        },
      },
    });
    const now = new Date();
    return tests.map((t) => {
      const attempt = t.attempts[0];
      const status = attempt?.submittedAt
        ? 'submitted'
        : attempt
          ? 'in_progress'
          : this.isOpen(t.kind, t.delayDays, e, now)
            ? 'open'
            : 'locked';
      return {
        kind: t.kind,
        title: t.title,
        timeLimitMin: t.timeLimitMin,
        status,
        opensAt: this.opensAt(t.kind, t.delayDays, e),
        attempt: attempt ?? null,
      };
    });
  }

  /** Starts the timer (or resumes an unfinished attempt). No AI help is available during a test. */
  async start(enrollmentId: string, kind: AssessmentKind, user: AuthUser) {
    const e = await this.enrollmentFor(enrollmentId, user);
    const a = await this.prisma.assessment.findUnique({
      where: { lineageId_kind: { lineageId: e.lineageId, kind } },
    });
    if (!a) throw AppException.notFound();

    let attempt = await this.prisma.assessmentAttempt.findUnique({
      where: { assessmentId_enrollmentId: { assessmentId: a.id, enrollmentId } },
    });
    if (attempt?.submittedAt)
      throw new AppException('ASSESSMENT_ALREADY_SUBMITTED', HttpStatus.CONFLICT);
    if (!attempt) {
      if (!this.isOpen(kind, a.delayDays, e)) {
        throw new AppException('ASSESSMENT_NOT_OPEN', HttpStatus.CONFLICT, {
          opensAt: this.opensAt(kind, a.delayDays, e),
        });
      }
      const now = new Date();
      attempt = await this.prisma.assessmentAttempt.upsert({
        where: { assessmentId_enrollmentId: { assessmentId: a.id, enrollmentId } },
        create: {
          assessmentId: a.id,
          enrollmentId,
          startedAt: now,
          deadlineAt: new Date(now.getTime() + a.timeLimitMin * 60_000),
        },
        update: {},
      });
    }
    return {
      kind,
      title: a.title,
      timeLimitMin: a.timeLimitMin,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      questions: publicQuestions(a.questions as unknown as Questions),
    };
  }

  async submit(
    enrollmentId: string,
    kind: AssessmentKind,
    dto: SubmitAssessmentDto,
    user: AuthUser,
  ) {
    const e = await this.enrollmentFor(enrollmentId, user);
    if (!validQuizAnswers(dto.answers))
      throw new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, { field: 'answers' });
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.assessment.findUnique({
        where: { lineageId_kind: { lineageId: e.lineageId, kind } },
      });
      if (!a) throw AppException.notFound();
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM assessment_attempts
        WHERE "assessmentId" = ${a.id}::uuid AND "enrollmentId" = ${enrollmentId}::uuid
        FOR UPDATE`;
      if (!rows.length)
        throw new AppException('ASSESSMENT_NOT_OPEN', HttpStatus.CONFLICT, {
          reason: 'not_started',
        });
      const attempt = await tx.assessmentAttempt.findUniqueOrThrow({ where: { id: rows[0].id } });
      if (attempt.submittedAt)
        throw new AppException('ASSESSMENT_ALREADY_SUBMITTED', HttpStatus.CONFLICT);

      const questions = a.questions as unknown as Questions;
      const config: QuizConfigDto = { questions, passMark: 0 };
      const { summary } = gradeQuiz(config, dto.answers);
      const now = new Date();
      const late = now.getTime() > attempt.deadlineAt.getTime() + GRACE_SEC * 1000;
      const done = await tx.assessmentAttempt.update({
        where: { id: attempt.id },
        data: { submittedAt: now, answers: dto.answers, score: summary.score as number, late },
        select: { submittedAt: true, score: true, late: true },
      });
      return { kind, ...done, questions: questions.length };
    });
  }
}
