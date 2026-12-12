import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';

const STAFF_ROLES = ['teacher', 'inst_admin'] as const;

/** Teachers and institution admins of the cohort's institution (or platform admins) run a cohort. */
@Injectable()
export class CohortAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async isStaffOf(
    institutionId: string,
    user: AuthUser,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    if (user.isPlatformAdmin) return true;
    const n = await db.membership.count({
      where: { userId: user.id, institutionId, role: { in: [...STAFF_ROLES] } },
    });
    return n > 0;
  }

  /** 404 for cohorts the user can't see at all, so ids don't leak across institutions. */
  async requireStaff(cohortId: string, user: AuthUser, db: Prisma.TransactionClient = this.prisma) {
    const cohort = await db.cohort.findUnique({
      where: { id: cohortId },
      select: { id: true, institutionId: true, trackId: true, aiModeOverrides: true },
    });
    if (!cohort || !(await this.isStaffOf(cohort.institutionId, user, db)))
      throw AppException.notFound();
    return cohort;
  }

  async requireInstitutionStaff(institutionId: string, user: AuthUser) {
    if (!(await this.isStaffOf(institutionId, user))) throw AppException.forbidden();
  }
}
