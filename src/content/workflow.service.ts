import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TrackStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { uuidv7 } from '../common/uuid';
import { ContentAccessService } from './content-access.service';
import { planTransition, readinessIssues, WorkflowAction } from './content-policy';
import { staffView, toReviewShape, treeInclude } from './content-views';

@Injectable()
export class WorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly audit: AuditService,
  ) {}

  submit(trackId: string, user: AuthUser, comment?: string) {
    return this.transition(trackId, 'submit', user, comment);
  }
  approve(trackId: string, user: AuthUser, comment?: string) {
    return this.transition(trackId, 'approve', user, comment);
  }
  requestChanges(trackId: string, user: AuthUser, comment: string) {
    return this.transition(trackId, 'request_changes', user, comment);
  }
  archive(trackId: string, user: AuthUser, comment?: string) {
    return this.transition(trackId, 'archive', user, comment);
  }

  private async transition(
    trackId: string,
    action: WorkflowAction,
    user: AuthUser,
    comment?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockRow(tx, trackId);
      const access = await this.access.forTrack(trackId, user, tx);
      if (!access.canView && !access.canEdit) throw AppException.notFound();

      const plan = planTransition(access.track.status, action, access.actor, access.scoped);
      if (!plan.ok) {
        throw plan.reason === 'FORBIDDEN'
          ? AppException.forbidden()
          : new AppException('INVALID_TRANSITION', HttpStatus.CONFLICT, {
              status: access.track.status,
              action,
            });
      }

      // Re-check readiness on approve too: defense in depth, even though content is locked in review.
      if (action === 'submit' || action === 'approve') {
        const tree = await tx.track.findUniqueOrThrow({
          where: { id: trackId },
          include: treeInclude,
        });
        const issues = readinessIssues(toReviewShape(tree));
        if (issues.length)
          throw new AppException('CONTENT_NOT_READY', HttpStatus.CONFLICT, { issues });
      }

      const now = new Date();
      if (action === 'approve') {
        // Retire the previously published revision first (one published revision per lineage).
        await tx.track.updateMany({
          where: { lineageId: access.track.lineageId, status: 'published', id: { not: trackId } },
          data: { status: 'archived', archivedAt: now },
        });
      }

      const stamps: Partial<Record<TrackStatus, Prisma.TrackUpdateInput>> = {
        in_review: { submittedAt: now },
        published: { publishedAt: now },
        archived: { archivedAt: now },
      };
      const updated = await tx.track.update({
        where: { id: trackId },
        data: { status: plan.to, ...stamps[plan.to] },
        include: treeInclude,
      });

      await tx.contentReview.create({
        data: {
          trackId,
          actorId: user.id,
          action,
          fromStatus: plan.from,
          toStatus: plan.to,
          comment: comment ?? null,
        },
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: `track.${action}`,
          subjectType: 'track',
          subjectId: trackId,
          meta: { from: plan.from, to: plan.to },
        },
        tx,
      );
      return staffView(updated);
    });
  }

  /**
   * Starts a new draft revision of a published (or archived) track by deep-copying its content.
   * Learners on the published revision are untouched until the new revision is approved.
   */
  async revise(trackId: string, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockRow(tx, trackId);
      const access = await this.access.requireEdit(trackId, user, tx);
      if (access.track.status !== 'published' && access.track.status !== 'archived') {
        throw new AppException('INVALID_TRANSITION', HttpStatus.CONFLICT, {
          status: access.track.status,
          action: 'revise',
        });
      }
      const open = await tx.track.findFirst({
        where: { lineageId: access.track.lineageId, status: { in: ['draft', 'in_review'] } },
        select: { id: true },
      });
      if (open)
        throw new AppException('REVISION_EXISTS', HttpStatus.CONFLICT, { trackId: open.id });

      const src = await tx.track.findUniqueOrThrow({
        where: { id: trackId },
        include: treeInclude,
      });
      const latest = await tx.track.aggregate({
        where: { lineageId: src.lineageId },
        _max: { revision: true },
      });
      const id = uuidv7();
      await tx.track.create({
        data: {
          id,
          lineageId: src.lineageId,
          revision: (latest._max.revision ?? src.revision) + 1,
          revisionOfId: src.id,
          institutionId: src.institutionId,
          title: src.title as Prisma.InputJsonValue,
          summary: src.summary as Prisma.InputJsonValue,
          subject: src.subject,
          level: src.level,
          languages: src.languages,
          origin: src.origin,
          defaultAiMode: src.defaultAiMode,
          createdById: user.id,
        },
      });
      for (const p of src.projects) {
        const project = await tx.project.create({
          data: {
            trackId: id,
            position: p.position,
            title: p.title as Prisma.InputJsonValue,
            goal: p.goal as Prisma.InputJsonValue,
          },
        });
        if (p.steps.length) {
          await tx.step.createMany({
            data: p.steps.map(({ id: _id, projectId: _p, createdAt: _c, updatedAt: _u, ...s }) => ({
              ...s,
              projectId: project.id,
              title: s.title as Prisma.InputJsonValue,
              task: s.task as Prisma.InputJsonValue,
              plantedProblems: s.plantedProblems as Prisma.InputJsonValue,
              hints: s.hints as Prisma.InputJsonValue,
              why: s.why as Prisma.InputJsonValue,
              toolNotes: s.toolNotes as Prisma.InputJsonValue,
              checkConfig: s.checkConfig as Prisma.InputJsonValue,
            })),
          });
        }
      }
      await tx.contentReview.create({
        data: {
          trackId: id,
          actorId: user.id,
          action: 'revise',
          fromStatus: src.status,
          toStatus: 'draft',
          comment: `Revision of ${src.id}`,
        },
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'track.revise',
          subjectType: 'track',
          subjectId: id,
          meta: { from: src.id },
        },
        tx,
      );
      return staffView(await tx.track.findUniqueOrThrow({ where: { id }, include: treeInclude }));
    });
  }
}
