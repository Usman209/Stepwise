import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, ReviewerType } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { sanitizeLearnerText } from '../ai-mentor/guardrails';
import { CohortAccessService } from '../cohorts/cohort-access.service';
import { ProgressService } from '../learning/progress.service';
import { ReviewDto } from './review.dto';

const submissionSelect = {
  id: true,
  body: true,
  url: true,
  status: true,
  elapsedSec: true,
  createdAt: true,
  reviewedAt: true,
  progress: {
    select: {
      id: true,
      attemptCount: true,
      hintsUsed: true,
      step: { select: { id: true, title: true, checkType: true, checkConfig: true } },
      enrollment: {
        select: {
          id: true,
          userId: true,
          cohortId: true,
          cohort: { select: { institutionId: true, name: true } },
          track: { select: { institutionId: true, title: true } },
          user: { select: { displayName: true } },
          groupMember: { select: { groupId: true } },
        },
      },
    },
  },
  reviews: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      reviewerType: true,
      decision: true,
      feedback: true,
      createdAt: true,
      reviewer: { select: { displayName: true } },
    },
  },
} satisfies Prisma.SubmissionSelect;

type Row = Prisma.SubmissionGetPayload<{ select: typeof submissionSelect }>;

/** Shape shown to reviewers: no answer keys, learner identified by display name only. */
function view(s: Row) {
  const e = s.progress.enrollment;
  const cfg = s.progress.step.checkConfig as {
    rubric?: unknown;
    prompt?: unknown;
    timeLimitMinutes?: number;
  };
  return {
    id: s.id,
    body: s.body,
    url: s.url,
    status: s.status,
    elapsedSec: s.elapsedSec,
    createdAt: s.createdAt,
    reviewedAt: s.reviewedAt,
    learner: { displayName: e.user.displayName, enrollmentId: e.id },
    cohort: e.cohort ? { id: e.cohortId, name: e.cohort.name } : null,
    track: { title: e.track.title },
    step: {
      id: s.progress.step.id,
      title: s.progress.step.title,
      checkType: s.progress.step.checkType,
      prompt: cfg.prompt,
      rubric: cfg.rubric,
      timeLimitMinutes: cfg.timeLimitMinutes,
    },
    process: { attempts: s.progress.attemptCount, hintsUsed: s.progress.hintsUsed },
    reviews: s.reviews,
  };
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CohortAccessService,
    private readonly progress: ProgressService,
    private readonly audit: AuditService,
  ) {}

  /** Which hat the user may review this submission with, if any. */
  private async reviewerType(s: Row, user: AuthUser): Promise<ReviewerType | null> {
    const e = s.progress.enrollment;
    const staffInst = e.cohort?.institutionId ?? e.track.institutionId;
    if (staffInst ? await this.access.isStaffOf(staffInst, user) : user.isPlatformAdmin)
      return 'teacher';

    const cfg = s.progress.step.checkConfig as { reviewer?: string };
    if (s.progress.step.checkType !== 'evidence' || cfg.reviewer !== 'peer' || !e.groupMember)
      return null;
    const mine = await this.prisma.groupMember.findFirst({
      where: { groupId: e.groupMember.groupId, enrollment: { userId: user.id } },
      select: { id: true },
    });
    return mine ? 'peer' : null;
  }

  private async load(id: string) {
    const s = await this.prisma.submission.findUnique({ where: { id }, select: submissionSelect });
    if (!s) throw AppException.notFound();
    return s;
  }

  /** Submissions waiting for this teacher: classes they teach, plus self-paced learners on their tracks. */
  async teacherQueue(user: AuthUser, cohortId?: string, status: 'pending' | 'all' = 'pending') {
    let scope: Prisma.EnrollmentWhereInput;
    if (cohortId) {
      await this.access.requireStaff(cohortId, user);
      scope = { cohortId };
    } else {
      const insts = (
        await this.prisma.membership.findMany({
          where: { userId: user.id, role: { in: ['teacher', 'inst_admin'] } },
          select: { institutionId: true },
        })
      ).map((m) => m.institutionId);
      scope = {
        OR: [
          { cohort: { institutionId: { in: insts } } },
          { cohortId: null, track: { institutionId: { in: insts } } },
          ...(user.isPlatformAdmin ? [{ cohortId: null, track: { institutionId: null } }] : []),
        ],
      };
    }
    const rows = await this.prisma.submission.findMany({
      where: {
        ...(status === 'pending' ? { status: 'pending' } : {}),
        progress: { enrollment: scope },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: submissionSelect,
    });
    return rows.map(view);
  }

  /** Peer-reviewed evidence from the learner's group (never their own). */
  async peerQueue(user: AuthUser) {
    const groups = (
      await this.prisma.groupMember.findMany({
        where: { enrollment: { userId: user.id } },
        select: { groupId: true },
      })
    ).map((g) => g.groupId);
    if (!groups.length) return [];
    const rows = await this.prisma.submission.findMany({
      where: {
        status: 'pending',
        progress: {
          step: { checkType: 'evidence' },
          enrollment: { userId: { not: user.id }, groupMember: { groupId: { in: groups } } },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
      select: submissionSelect,
    });
    return rows
      .filter((r) => (r.progress.step.checkConfig as { reviewer?: string }).reviewer === 'peer')
      .map(view);
  }

  async get(id: string, user: AuthUser) {
    const s = await this.load(id);
    if (s.progress.enrollment.userId !== user.id && !(await this.reviewerType(s, user))) {
      throw AppException.notFound();
    }
    return view(s);
  }

  async review(id: string, dto: ReviewDto, user: AuthUser) {
    const s = await this.load(id);
    if (s.progress.enrollment.userId === user.id) {
      throw new AppException('CANNOT_REVIEW_OWN', HttpStatus.FORBIDDEN);
    }
    const as = await this.reviewerType(s, user);
    if (!as) throw AppException.notFound();

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM step_progress WHERE id = ${s.progress.id}::uuid FOR UPDATE`;
      const current = await tx.submission.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      if (current.status !== 'pending') {
        throw new AppException('SUBMISSION_ALREADY_REVIEWED', HttpStatus.CONFLICT);
      }
      await tx.review.create({
        data: {
          submissionId: id,
          reviewerId: user.id,
          reviewerType: as,
          decision: dto.decision,
          feedback: sanitizeLearnerText(dto.feedback, 4000),
        },
      });
      await tx.submission.update({
        where: { id },
        data: { status: dto.decision, reviewedAt: new Date() },
      });
      const p = await tx.stepProgress.findUniqueOrThrow({
        where: { id: s.progress.id },
        select: { state: true },
      });
      if (p.state === 'checking') {
        await this.progress.applyCheckOutcome(
          tx,
          s.progress.id,
          dto.decision === 'approved' ? 'passed' : 'failed',
        );
      }
      await this.audit.log(
        {
          actorId: user.id,
          action: 'submission.reviewed',
          subjectType: 'submission',
          subjectId: id,
          meta: { decision: dto.decision, reviewerType: as },
        },
        tx,
      );
    });
    return this.get(id, user);
  }
}
