import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { PasswordHasher } from '../auth/password-hasher';
import { TokenService } from '../auth/token.service';

/** Typed confirmation for accounts without a password (Google sign-in). */
export const DELETE_CONFIRMATION = 'DELETE MY ACCOUNT';

@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  /** Everything we hold about the learner, as JSON. Secrets (password hash, tokens) are never included. */
  async export(user: AuthUser) {
    const data = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        id: true,
        email: true,
        displayName: true,
        locale: true,
        certNameConsent: true,
        createdAt: true,
        lastLoginAt: true,
        memberships: {
          select: { role: true, createdAt: true, institution: { select: { name: true } } },
        },
        oauthAccounts: { select: { provider: true, createdAt: true } },
        aiUsage: { select: { day: true, requests: true, inputTokens: true, outputTokens: true } },
        reviews: {
          select: { reviewerType: true, decision: true, feedback: true, createdAt: true },
        },
        enrollments: {
          select: {
            id: true,
            status: true,
            createdAt: true,
            completedAt: true,
            track: { select: { title: true, revision: true } },
            cohort: { select: { name: true } },
            certificate: {
              select: { publicId: true, displayName: true, issuedAt: true, revokedAt: true },
            },
            assessments: {
              select: {
                startedAt: true,
                submittedAt: true,
                answers: true,
                score: true,
                late: true,
                assessment: { select: { kind: true } },
              },
            },
            steps: {
              orderBy: { sequence: 'asc' },
              select: {
                sequence: true,
                state: true,
                attemptCount: true,
                hintsUsed: true,
                passedAt: true,
                step: { select: { title: true } },
                attempts: { select: { description: true, artifacts: true, createdAt: true } },
                hints: {
                  select: {
                    level: true,
                    learnerQuestion: true,
                    shown: true,
                    source: true,
                    createdAt: true,
                  },
                },
                aiMessages: { select: { kind: true, role: true, content: true, createdAt: true } },
                checkRuns: {
                  select: {
                    checkType: true,
                    status: true,
                    input: true,
                    result: true,
                    createdAt: true,
                  },
                },
                submissions: {
                  select: {
                    body: true,
                    url: true,
                    status: true,
                    elapsedSec: true,
                    createdAt: true,
                    reviews: {
                      select: {
                        reviewerType: true,
                        decision: true,
                        feedback: true,
                        createdAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    await this.audit.log({
      actorId: user.id,
      action: 'user.data_exported',
      subjectType: 'user',
      subjectId: user.id,
    });
    return { exportedAt: new Date(), format: 'stepwise-export/1', user: data };
  }

  /** Who looked at my process evidence, and when (staff views are audited). */
  async accessLog(user: AuthUser) {
    const enrollmentIds = (
      await this.prisma.enrollment.findMany({ where: { userId: user.id }, select: { id: true } })
    ).map((e) => e.id);
    if (!enrollmentIds.length) return [];
    const rows = await this.prisma.auditLog.findMany({
      where: {
        action: 'learner.evidence_viewed',
        subjectType: 'enrollment',
        subjectId: { in: enrollmentIds },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { createdAt: true, subjectId: true, actor: { select: { displayName: true } } },
    });
    return rows.map((r) => ({
      viewedAt: r.createdAt,
      enrollmentId: r.subjectId,
      viewer: r.actor?.displayName ?? null,
    }));
  }

  /**
   * Deletes the learner's data and anonymises the account row (kept only so content and
   * audit records others depend on stay consistent). Sign-in stops working immediately;
   * refresh tokens are revoked, and any access token expires within its short TTL.
   */
  async deleteAccount(
    user: AuthUser,
    password: string | undefined,
    confirmation: string | undefined,
  ) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { id: true, passwordHash: true, isPlatformAdmin: true, deletedAt: true },
    });
    if (u.deletedAt) throw AppException.notFound();
    // A platform admin must hand over first, so the platform is never left without one.
    if (u.isPlatformAdmin) throw new AppException('ADMIN_CANNOT_SELF_DELETE', HttpStatus.CONFLICT);
    const ok = u.passwordHash
      ? !!password && (await this.hasher.verify(u.passwordHash, password))
      : confirmation === DELETE_CONFIRMATION;
    if (!ok) throw new AppException('DELETE_NOT_CONFIRMED', HttpStatus.FORBIDDEN);

    await this.tokens.revokeAllForUser(u.id);
    await this.prisma.$transaction(async (tx) => {
      // Enrollments cascade to progress, attempts, hints, AI messages, checks, submissions
      // (and reviews of them), group membership, test attempts and certificates.
      await tx.enrollment.deleteMany({ where: { userId: u.id } });
      await tx.membership.deleteMany({ where: { userId: u.id } });
      await tx.oAuthAccount.deleteMany({ where: { userId: u.id } });
      await tx.aiUsageDaily.deleteMany({ where: { userId: u.id } });
      await tx.refreshToken.deleteMany({ where: { userId: u.id } });
      await tx.user.update({
        where: { id: u.id },
        data: {
          email: `deleted-${u.id}@deleted.invalid`,
          displayName: 'Deleted user',
          passwordHash: null,
          certNameConsent: false,
          deletedAt: new Date(),
        },
      });
      // Reviews this person wrote for others stay (they are part of someone else's record),
      // but now show "Deleted user".
      await this.audit.log(
        { actorId: u.id, action: 'user.deleted', subjectType: 'user', subjectId: u.id },
        tx,
      );
    });
  }
}
