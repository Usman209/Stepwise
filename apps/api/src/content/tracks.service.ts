import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { cursorWhere, pageArgs, PageQueryDto, toPage } from '../common/pagination/pagination';
import { uuidv7 } from '../common/uuid';
import { ContentAccessService } from './content-access.service';
import { canEdit, readinessIssues } from './content-policy';
import {
  outlineView,
  staffView,
  toReviewShape,
  trackListSelect,
  treeInclude,
} from './content-views';
import { CreateTrackDto, ManageTracksQueryDto, UpdateTrackDto } from './dto/content.dto';

const json = (v: unknown) => v as Prisma.InputJsonValue;

@Injectable()
export class TracksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateTrackDto, user: AuthUser) {
    const institutionId = dto.institutionId ?? null;
    const roles = await this.access.rolesIn(user.id, institutionId);
    if (!canEdit({ roles, isPlatformAdmin: user.isPlatformAdmin }, institutionId !== null)) {
      throw AppException.forbidden();
    }
    const id = uuidv7();
    const track = await this.prisma.track.create({
      data: {
        id,
        lineageId: id,
        institutionId,
        title: json(dto.title),
        summary: json(dto.summary),
        subject: dto.subject,
        level: dto.level,
        languages: dto.languages,
        defaultAiMode: dto.defaultAiMode ?? 'hints_only',
        createdById: user.id,
      },
      include: treeInclude,
    });
    await this.audit.log({
      actorId: user.id,
      action: 'track.created',
      subjectType: 'track',
      subjectId: id,
      meta: { institutionId },
    });
    return staffView(track);
  }

  /** Published tracks a user may enroll in: the platform catalog plus their institutions' tracks. */
  async catalog(user: AuthUser, q: PageQueryDto) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: user.id },
      select: { institutionId: true },
    });
    const institutionIds = [...new Set(memberships.map((m) => m.institutionId))];
    const rows = await this.prisma.track.findMany({
      where: {
        status: 'published',
        OR: [{ institutionId: null }, { institutionId: { in: institutionIds } }],
        ...cursorWhere(q),
      },
      ...pageArgs(q),
      select: trackListSelect,
    });
    return toPage(rows, q);
  }

  /** Staff list (any status) for one institution, or the platform catalog for platform admins. */
  async manageList(user: AuthUser, q: ManageTracksQueryDto) {
    const institutionId = q.institutionId ?? null;
    const roles = await this.access.rolesIn(user.id, institutionId);
    if (!canEdit({ roles, isPlatformAdmin: user.isPlatformAdmin }, institutionId !== null))
      throw AppException.forbidden();
    const rows = await this.prisma.track.findMany({
      where: { institutionId, ...(q.status ? { status: q.status } : {}), ...cursorWhere(q) },
      ...pageArgs(q),
      select: trackListSelect,
    });
    return toPage(rows, q);
  }

  async get(trackId: string, user: AuthUser) {
    const access = await this.access.forTrack(trackId, user);
    if (!access.canView) throw AppException.notFound();
    const tree = await this.prisma.track.findUniqueOrThrow({
      where: { id: trackId },
      include: treeInclude,
    });
    return access.canEdit ? staffView(tree) : outlineView(tree);
  }

  async update(trackId: string, dto: UpdateTrackDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const data: Prisma.TrackUpdateInput = {
        ...(dto.title && { title: json(dto.title) }),
        ...(dto.summary && { summary: json(dto.summary) }),
        ...(dto.subject && { subject: dto.subject }),
        ...(dto.level && { level: dto.level }),
        ...(dto.languages && { languages: dto.languages }),
        ...(dto.defaultAiMode && { defaultAiMode: dto.defaultAiMode }),
      };
      const track = await tx.track.update({ where: { id: trackId }, data, include: treeInclude });
      return staffView(track);
    });
  }

  async readiness(trackId: string, user: AuthUser) {
    await this.access.requireEdit(trackId, user);
    const tree = await this.prisma.track.findUniqueOrThrow({
      where: { id: trackId },
      include: treeInclude,
    });
    const issues = readinessIssues(toReviewShape(tree));
    return { ready: issues.length === 0, issues };
  }

  async reviews(trackId: string, user: AuthUser) {
    await this.access.requireEdit(trackId, user);
    return this.prisma.contentReview.findMany({
      where: { trackId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        action: true,
        fromStatus: true,
        toStatus: true,
        comment: true,
        createdAt: true,
        actor: { select: { id: true, displayName: true } },
      },
    });
  }
}
