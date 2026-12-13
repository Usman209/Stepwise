import { HttpStatus, Injectable } from '@nestjs/common';
import { CheckType, ContentOrigin, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { validateCheckConfig } from '../checks/check-configs';
import { ContentAccessService } from './content-access.service';
import {
  CreateProjectDto,
  CreateStepDto,
  ReorderDto,
  UpdateProjectDto,
  UpdateStepDto,
} from './dto/content.dto';

const json = (v: unknown) => v as Prisma.InputJsonValue;

/** After adding content, mark the track as mixed if human and AI content now coexist. */
export function mergeOrigin(
  current: ContentOrigin,
  added: 'human' | 'ai_draft',
  trackHadContent: boolean,
): ContentOrigin {
  if (!trackHadContent) return added;
  return current === added ? current : 'mixed';
}

export function checkedConfig(type: CheckType, raw: unknown): Prisma.InputJsonValue {
  const res = validateCheckConfig(type, raw);
  if (!res.ok)
    throw new AppException('CHECK_CONFIG_INVALID', HttpStatus.BAD_REQUEST, { issues: res.issues });
  return res.value as Prisma.InputJsonValue;
}

/** Maps a validated step DTO to Prisma create data. Used by manual authoring and AI drafts. */
export function stepCreateData(
  dto: CreateStepDto,
  projectId: string,
  position: number,
  aiGenerated: boolean,
): Prisma.StepCreateManyInput {
  return {
    projectId,
    position,
    title: json(dto.title),
    task: json(dto.task),
    plantedProblems: json(dto.plantedProblems ?? []),
    hints: json(dto.hints ?? []),
    maxHints: dto.maxHints ?? 3,
    why: json(dto.why),
    toolLevel: dto.toolLevel,
    toolNotes: json(dto.toolNotes ?? {}),
    aiMode: dto.aiMode ?? null,
    checkType: dto.checkType,
    checkConfig: checkedConfig(dto.checkType, dto.checkConfig),
    solutionMarkers: dto.solutionMarkers ?? [],
    estimatedMinutes: dto.estimatedMinutes ?? null,
    aiGenerated,
  };
}

@Injectable()
export class CurriculumService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Projects ─────────────

  async addProject(trackId: string, dto: CreateProjectDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const last = await tx.project.aggregate({ where: { trackId }, _max: { position: true } });
      return tx.project.create({
        data: {
          trackId,
          position: (last._max.position ?? -1) + 1,
          title: json(dto.title),
          goal: json(dto.goal),
        },
      });
    });
  }

  async updateProject(projectId: string, dto: UpdateProjectDto, user: AuthUser) {
    const trackId = await this.access.trackIdOfProject(projectId);
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      return tx.project.update({
        where: { id: projectId },
        data: {
          ...(dto.title && { title: json(dto.title) }),
          ...(dto.goal && { goal: json(dto.goal) }),
        },
      });
    });
  }

  async deleteProject(projectId: string, user: AuthUser) {
    const trackId = await this.access.trackIdOfProject(projectId);
    await this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      // Draft versions go with their steps (published ones are immutable and block deletion).
      await tx.stepVersion.deleteMany({ where: { step: { projectId }, publishedAt: null } });
      await tx.project.delete({ where: { id: projectId } });
    });
  }

  async reorderProjects(trackId: string, dto: ReorderDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const existing = await tx.project.findMany({ where: { trackId }, select: { id: true } });
      assertSameSet(
        existing.map((p) => p.id),
        dto.ids,
      );
      await Promise.all(
        dto.ids.map((id, position) => tx.project.update({ where: { id }, data: { position } })),
      );
    });
  }

  // ───────────── Steps ─────────────

  async addStep(projectId: string, dto: CreateStepDto, user: AuthUser) {
    const trackId = await this.access.trackIdOfProject(projectId);
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const last = await tx.step.aggregate({ where: { projectId }, _max: { position: true } });
      const step = await tx.step.create({
        data: stepCreateData(dto, projectId, (last._max.position ?? -1) + 1, false),
      });
      await this.touchOrigin(tx, trackId, 'human');
      return step;
    });
  }

  async updateStep(stepId: string, dto: UpdateStepDto, user: AuthUser) {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const current = await tx.step.findUniqueOrThrow({
        where: { id: stepId },
        select: { checkType: true, checkConfig: true },
      });

      const data: Prisma.StepUpdateInput = {
        ...(dto.title && { title: json(dto.title) }),
        ...(dto.task && { task: json(dto.task) }),
        ...(dto.plantedProblems && { plantedProblems: json(dto.plantedProblems) }),
        ...(dto.hints && { hints: json(dto.hints) }),
        ...(dto.maxHints !== undefined && { maxHints: dto.maxHints }),
        ...(dto.why && { why: json(dto.why) }),
        ...(dto.toolLevel && { toolLevel: dto.toolLevel }),
        ...(dto.toolNotes && { toolNotes: json(dto.toolNotes) }),
        ...(dto.aiMode !== undefined && { aiMode: dto.aiMode }),
        ...(dto.solutionMarkers && { solutionMarkers: dto.solutionMarkers }),
        ...(dto.estimatedMinutes !== undefined && { estimatedMinutes: dto.estimatedMinutes }),
      };
      // Type and config must always agree, so validate the combination whenever either changes.
      if (dto.checkType || dto.checkConfig) {
        const type = dto.checkType ?? current.checkType;
        data.checkType = type;
        data.checkConfig = checkedConfig(type, dto.checkConfig ?? current.checkConfig);
      }
      return tx.step.update({ where: { id: stepId }, data });
    });
  }

  async deleteStep(stepId: string, user: AuthUser) {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    await this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      await tx.stepVersion.deleteMany({ where: { stepId, publishedAt: null } });
      await tx.step.delete({ where: { id: stepId } });
    });
  }

  async reorderSteps(projectId: string, dto: ReorderDto, user: AuthUser) {
    const trackId = await this.access.trackIdOfProject(projectId);
    await this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const existing = await tx.step.findMany({ where: { projectId }, select: { id: true } });
      assertSameSet(
        existing.map((s) => s.id),
        dto.ids,
      );
      await Promise.all(
        dto.ids.map((id, position) => tx.step.update({ where: { id }, data: { position } })),
      );
    });
  }

  /**
   * A human confirms they have read and checked an AI-drafted step (planted problems run as described,
   * hints don't give the answer away). Required before the track can go to review.
   */
  async confirmReview(stepId: string, user: AuthUser) {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const step = await tx.step.update({
        where: { id: stepId },
        data: { humanReviewedAt: new Date(), humanReviewedById: user.id },
        select: { id: true, aiGenerated: true, humanReviewedAt: true },
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'step.review_confirmed',
          subjectType: 'step',
          subjectId: stepId,
          meta: { trackId },
        },
        tx,
      );
      return step;
    });
  }

  private async touchOrigin(
    tx: Prisma.TransactionClient,
    trackId: string,
    added: 'human' | 'ai_draft',
  ) {
    const track = await tx.track.findUniqueOrThrow({
      where: { id: trackId },
      select: { origin: true },
    });
    const stepCount = await tx.step.count({ where: { project: { trackId } } });
    const origin = mergeOrigin(track.origin, added, stepCount > 1);
    if (origin !== track.origin)
      await tx.track.update({ where: { id: trackId }, data: { origin } });
  }
}

function assertSameSet(existing: string[], given: string[]) {
  const a = new Set(existing);
  if (a.size !== given.length || !given.every((id) => a.has(id))) {
    throw new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, {
      reason: 'ids must list every child exactly once',
    });
  }
}
