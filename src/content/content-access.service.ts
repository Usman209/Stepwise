import { HttpStatus, Injectable } from '@nestjs/common';
import { InstitutionRole, Prisma, TrackStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { Actor, canApprove, canEdit, isEditable } from './content-policy';

export interface TrackRef {
  id: string;
  institutionId: string | null;
  status: TrackStatus;
  lineageId: string;
}

export interface TrackAccess {
  track: TrackRef;
  actor: Actor;
  scoped: boolean;
  canEdit: boolean;
  canApprove: boolean;
  /** Any signed-in user can view published tracks in the platform catalog or in an institution they belong to. */
  canView: boolean;
}

@Injectable()
export class ContentAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async rolesIn(userId: string, institutionId: string | null): Promise<InstitutionRole[]> {
    if (!institutionId) return [];
    const rows = await this.prisma.membership.findMany({
      where: { userId, institutionId },
      select: { role: true },
    });
    return rows.map((r) => r.role);
  }

  async forTrack(
    trackId: string,
    user: AuthUser,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<TrackAccess> {
    const track = await db.track.findUnique({
      where: { id: trackId },
      select: { id: true, institutionId: true, status: true, lineageId: true },
    });
    if (!track) throw AppException.notFound();
    return this.evaluate(track, user);
  }

  async evaluate(track: TrackRef, user: AuthUser): Promise<TrackAccess> {
    const roles = await this.rolesIn(user.id, track.institutionId);
    const actor: Actor = { roles, isPlatformAdmin: user.isPlatformAdmin };
    const scoped = track.institutionId !== null;
    const edit = canEdit(actor, scoped);
    const visibleToMember = track.institutionId === null || roles.length > 0;
    return {
      track,
      actor,
      scoped,
      canEdit: edit,
      canApprove: canApprove(actor, scoped),
      canView: edit || (track.status === 'published' && visibleToMember),
    };
  }

  /** For staff operations: 404 if the user can't even see the track, 403 if they can see but not edit. */
  async requireEdit(
    trackId: string,
    user: AuthUser,
    db?: Prisma.TransactionClient,
  ): Promise<TrackAccess> {
    const access = await this.forTrack(trackId, user, db);
    if (!access.canEdit) throw access.canView ? AppException.forbidden() : AppException.notFound();
    return access;
  }

  /**
   * Inside a transaction: lock the track row, check edit rights and that it is still a draft.
   * Prevents an edit from racing with a submit/approve.
   */
  async lockForEdit(
    tx: Prisma.TransactionClient,
    trackId: string,
    user: AuthUser,
  ): Promise<TrackAccess> {
    await this.lockRow(tx, trackId);
    const access = await this.requireEdit(trackId, user, tx);
    if (!isEditable(access.track.status))
      throw new AppException('CONTENT_LOCKED', HttpStatus.CONFLICT);
    return access;
  }

  async lockRow(tx: Prisma.TransactionClient, trackId: string): Promise<void> {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM tracks WHERE id = ${trackId}::uuid FOR UPDATE`;
    if (!rows.length) throw AppException.notFound();
  }

  /** Resolves the owning track of a project or step. */
  async trackIdOfProject(projectId: string): Promise<string> {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { trackId: true },
    });
    if (!p) throw AppException.notFound();
    return p.trackId;
  }

  async trackIdOfStep(stepId: string): Promise<{ trackId: string; projectId: string }> {
    const s = await this.prisma.step.findUnique({
      where: { id: stepId },
      select: { projectId: true, project: { select: { trackId: true } } },
    });
    if (!s) throw AppException.notFound();
    return { trackId: s.project.trackId, projectId: s.projectId };
  }
}
