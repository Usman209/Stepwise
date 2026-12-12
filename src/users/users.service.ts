import { Injectable } from '@nestjs/common';
import { InstitutionRole, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { UpdateMeDto } from './dto/user.dto';

const meSelect = {
  id: true,
  email: true,
  displayName: true,
  locale: true,
  isPlatformAdmin: true,
  certNameConsent: true,
  createdAt: true,
  memberships: {
    select: { role: true, institution: { select: { id: true, name: true, slug: true } } },
  },
} as const;
type MeRow = Prisma.UserGetPayload<{ select: typeof meSelect }>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async me(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: meSelect,
    });
    if (!user) throw AppException.unauthenticated();
    return this.shape(user);
  }

  async updateMe(userId: string, dto: UpdateMeDto) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: meSelect,
    });
    return this.shape(user);
  }

  /** Groups memberships by institution: [{ institution, roles: [...] }]. */
  private shape(user: MeRow) {
    const byInst = new Map<
      string,
      { institution: MeRow['memberships'][number]['institution']; roles: InstitutionRole[] }
    >();
    for (const m of user.memberships) {
      const entry = byInst.get(m.institution.id) ?? { institution: m.institution, roles: [] };
      entry.roles.push(m.role);
      byInst.set(m.institution.id, entry);
    }
    const { memberships: _memberships, ...profile } = user;
    return {
      ...profile,
      dir: user.locale === 'ur' ? 'rtl' : 'ltr',
      institutions: [...byInst.values()],
    };
  }
}
