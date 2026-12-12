import { HttpStatus, Injectable } from '@nestjs/common';
import { InstitutionRole, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import { hashToken, randomToken } from '../common/crypto/tokens';
import { cursorWhere, pageArgs, PageQueryDto, toPage } from '../common/pagination/pagination';
import { CreateInvitationDto } from './dto/institution.dto';

const DAY_MS = 86_400_000;

/** Which roles each inviter role may hand out. */
const CAN_INVITE: Record<InstitutionRole, InstitutionRole[]> = {
  inst_admin: ['learner', 'teacher', 'author', 'inst_admin'],
  teacher: ['learner'],
  author: [],
  learner: [],
};

export function canInvite(
  inviterRoles: InstitutionRole[],
  target: InstitutionRole,
  isPlatformAdmin: boolean,
) {
  return isPlatformAdmin || inviterRoles.some((r) => CAN_INVITE[r].includes(target));
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  private hash(token: string) {
    return hashToken(token, this.config.jwt.refreshSecret);
  }

  /**
   * Creates an invite. The raw token is returned once and never stored.
   * Email delivery is added with the notifications module; for now the caller shares the link.
   */
  async create(
    institutionId: string,
    dto: CreateInvitationDto,
    actor: { id: string; roles: InstitutionRole[]; isPlatformAdmin: boolean },
  ) {
    if (!canInvite(actor.roles, dto.role, actor.isPlatformAdmin))
      throw AppException.forbidden({ role: dto.role });

    const token = randomToken();
    const inv = await this.prisma.invitation.create({
      data: {
        institutionId,
        role: dto.role,
        email: dto.email ?? null,
        maxUses: dto.email ? 1 : (dto.maxUses ?? 1),
        tokenHash: this.hash(token),
        expiresAt: new Date(Date.now() + (dto.expiresInDays ?? 7) * DAY_MS),
        createdById: actor.id,
      },
      select: { id: true, role: true, email: true, maxUses: true, expiresAt: true },
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'invitation.created',
      subjectType: 'invitation',
      subjectId: inv.id,
      meta: { institutionId, role: dto.role, kind: dto.email ? 'email' : 'link' },
    });
    return { ...inv, token, url: `${this.config.webUrl}/invite/${token}` };
  }

  async list(institutionId: string, q: PageQueryDto) {
    const rows = await this.prisma.invitation.findMany({
      where: { institutionId, ...cursorWhere(q) },
      ...pageArgs(q),
      select: {
        id: true,
        role: true,
        email: true,
        maxUses: true,
        uses: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
    return toPage(rows, q);
  }

  async revoke(institutionId: string, invitationId: string, actorId: string) {
    const res = await this.prisma.invitation.updateMany({
      where: { id: invitationId, institutionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!res.count) throw AppException.notFound();
    await this.audit.log({
      actorId,
      action: 'invitation.revoked',
      subjectType: 'invitation',
      subjectId: invitationId,
    });
  }

  /** Public preview: just enough to show "Join <institution> as <role>". Never reveals the invitee email. */
  async preview(token: string) {
    const inv = await this.findUsable(this.prisma, token);
    return {
      institution: { id: inv.institution.id, name: inv.institution.name },
      role: inv.role,
      emailRestricted: inv.email !== null,
      expiresAt: inv.expiresAt,
    };
  }

  /** Consumes one use of the invite and grants the role. Safe under concurrent accepts. */
  async accept(token: string, user: { id: string; email: string }, tx?: Prisma.TransactionClient) {
    const run = async (t: Prisma.TransactionClient) => {
      const inv = await this.findUsable(t, token);
      if (inv.email && inv.email !== user.email.toLowerCase()) {
        throw new AppException('INVITATION_EMAIL_MISMATCH', HttpStatus.FORBIDDEN);
      }
      // Atomic claim: only succeeds while uses < maxUses.
      const claimed = await t.$executeRaw`
        UPDATE invitations SET uses = uses + 1
        WHERE id = ${inv.id}::uuid AND uses < "maxUses" AND "revokedAt" IS NULL AND "expiresAt" > now()`;
      if (claimed !== 1) throw new AppException('INVITATION_INVALID', HttpStatus.GONE);

      await t.membership.createMany({
        data: [{ userId: user.id, institutionId: inv.institutionId, role: inv.role }],
        skipDuplicates: true,
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'invitation.accepted',
          subjectType: 'invitation',
          subjectId: inv.id,
          meta: { institutionId: inv.institutionId, role: inv.role },
        },
        t,
      );
      return { institutionId: inv.institutionId, role: inv.role };
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  private async findUsable(db: Prisma.TransactionClient, token: string) {
    const inv = await db.invitation.findUnique({
      where: { tokenHash: this.hash(token) },
      include: { institution: { select: { id: true, name: true } } },
    });
    if (!inv || inv.revokedAt || inv.expiresAt <= new Date() || inv.uses >= inv.maxUses) {
      throw new AppException('INVITATION_INVALID', HttpStatus.GONE);
    }
    return inv;
  }
}
