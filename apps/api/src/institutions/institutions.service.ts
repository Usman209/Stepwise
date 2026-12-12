import { HttpStatus, Injectable } from '@nestjs/common';
import { InstitutionRole, Prisma } from '../generated/prisma/client';

/** Prevents two concurrent demotions from both passing the last-admin check. */
const SERIALIZABLE = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import { cursorWhere, pageArgs, toPage } from '../common/pagination/pagination';
import { CreateInstitutionDto, MembersQueryDto } from './dto/institution.dto';

@Injectable()
export class InstitutionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateInstitutionDto, actorId: string) {
    const inst = await this.prisma.institution.create({
      data: { name: dto.name, slug: dto.slug },
      select: { id: true, name: true, slug: true, createdAt: true },
    });
    await this.audit.log({
      actorId,
      action: 'institution.created',
      subjectType: 'institution',
      subjectId: inst.id,
    });
    return inst;
  }

  async get(id: string) {
    const inst = await this.prisma.institution.findUnique({
      where: { id },
      select: { id: true, name: true, slug: true, createdAt: true },
    });
    if (!inst) throw AppException.notFound();
    return inst;
  }

  /**
   * Members grouped per user. Email is shown only to institution admins (data minimisation).
   * Paginates over memberships, so a user with two roles may span a page boundary.
   */
  async listMembers(
    institutionId: string,
    q: MembersQueryDto,
    viewerRoles: InstitutionRole[],
    viewerIsPlatformAdmin: boolean,
  ) {
    const showEmail = viewerIsPlatformAdmin || viewerRoles.includes('inst_admin');
    const rows = await this.prisma.membership.findMany({
      where: { institutionId, ...(q.role ? { role: q.role } : {}), ...cursorWhere(q) },
      ...pageArgs(q),
      select: {
        id: true,
        role: true,
        createdAt: true,
        user: { select: { id: true, displayName: true, email: showEmail } },
      },
    });
    return toPage(rows, q, (m) => ({
      membershipId: m.id,
      role: m.role,
      joinedAt: m.createdAt,
      user: {
        id: m.user.id,
        displayName: m.user.displayName,
        ...(showEmail ? { email: m.user.email } : {}),
      },
    }));
  }

  /** Replaces a member's roles. Guards against removing the last institution admin. */
  async setMemberRoles(
    institutionId: string,
    userId: string,
    roles: InstitutionRole[],
    actorId: string,
    requestId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.membership.findMany({
        where: { institutionId, userId },
        select: { role: true },
      });
      if (!current.length) throw AppException.notFound();

      if (current.some((m) => m.role === 'inst_admin') && !roles.includes('inst_admin')) {
        await this.assertNotLastAdmin(tx, institutionId);
      }
      await tx.membership.deleteMany({ where: { institutionId, userId, role: { notIn: roles } } });
      await tx.membership.createMany({
        data: roles.map((role) => ({ institutionId, userId, role })),
        skipDuplicates: true,
      });
      await this.audit.log(
        {
          actorId,
          action: 'membership.roles_changed',
          subjectType: 'user',
          subjectId: userId,
          meta: { institutionId, from: current.map((m) => m.role), to: roles },
          requestId,
        },
        tx,
      );
      return { userId, roles };
    }, SERIALIZABLE);
  }

  async removeMember(institutionId: string, userId: string, actorId: string, requestId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.membership.findMany({
        where: { institutionId, userId },
        select: { role: true },
      });
      if (!current.length) throw AppException.notFound();
      if (current.some((m) => m.role === 'inst_admin'))
        await this.assertNotLastAdmin(tx, institutionId);
      await tx.membership.deleteMany({ where: { institutionId, userId } });
      await this.audit.log(
        {
          actorId,
          action: 'membership.removed',
          subjectType: 'user',
          subjectId: userId,
          meta: { institutionId },
          requestId,
        },
        tx,
      );
    }, SERIALIZABLE);
  }

  private async assertNotLastAdmin(tx: Pick<PrismaService, 'membership'>, institutionId: string) {
    const admins = await tx.membership.count({ where: { institutionId, role: 'inst_admin' } });
    if (admins <= 1) throw new AppException('LAST_ADMIN', HttpStatus.CONFLICT);
  }
}
