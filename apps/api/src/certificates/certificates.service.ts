import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { CohortAccessService } from '../cohorts/cohort-access.service';
import { ProgressService } from '../learning/progress.service';
import { normalizedGain } from '../assessments/gain';
import { certificateName } from './cert-name';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** 12 random chars (~59 bits) from an unambiguous alphabet: unguessable, short enough to type. */
export function newPublicId(): string {
  const bytes = randomBytes(12);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Pre and delayed post-test scores, read live: the post-test usually comes after the certificate. */
async function gainFor(db: Prisma.TransactionClient, enrollmentId: string) {
  const rows = await db.assessmentAttempt.findMany({
    where: { enrollmentId, submittedAt: { not: null } },
    select: { score: true, assessment: { select: { kind: true } } },
  });
  const pre = rows.find((r) => r.assessment.kind === 'pre')?.score ?? null;
  const post = rows.find((r) => r.assessment.kind === 'post')?.score ?? null;
  return {
    status: post === null ? 'pending' : 'measured',
    pre,
    post,
    normalizedGain: pre !== null && post !== null ? normalizedGain(pre, post) : null,
  };
}

@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly progress: ProgressService,
    private readonly access: CohortAccessService,
    private readonly audit: AuditService,
  ) {}

  async issue(enrollmentId: string, user: AuthUser) {
    await this.progress.ownEnrollment(enrollmentId, user);
    const e = await this.prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: {
        id: true,
        createdAt: true,
        completedAt: true,
        certificate: true,
        user: { select: { displayName: true, certNameConsent: true } },
        cohort: { select: { name: true } },
        track: {
          select: {
            title: true,
            revision: true,
            subject: true,
            level: true,
            institution: { select: { name: true } },
          },
        },
        steps: {
          select: {
            state: true,
            step: { select: { checkType: true } },
            submissions: { where: { status: 'approved' }, select: { id: true } },
          },
        },
      },
    });
    if (e.certificate) return this.view(e.certificate.publicId);
    if (!e.completedAt) throw new AppException('ENROLLMENT_NOT_COMPLETED', HttpStatus.CONFLICT);

    const byType: Record<string, number> = {};
    e.steps.forEach((s) => {
      if (s.state === 'passed') byType[s.step.checkType] = (byType[s.step.checkType] ?? 0) + 1;
    });
    const snapshot = {
      track: {
        title: e.track.title,
        revision: e.track.revision,
        subject: e.track.subject,
        level: e.track.level,
      },
      issuer: e.track.institution?.name ?? 'Stepwise',
      cohort: e.cohort?.name ?? null,
      enrolledAt: e.createdAt,
      completedAt: e.completedAt,
      evidence: {
        stepsPassed: e.steps.filter((s) => s.state === 'passed').length,
        stepsTotal: e.steps.length,
        byCheckType: byType,
        reviewedSubmissions: e.steps.reduce((n, s) => n + s.submissions.length, 0),
      },
    };
    let cert;
    for (let i = 0; ; i++) {
      try {
        cert = await this.prisma.certificate.create({
          data: {
            enrollmentId,
            publicId: newPublicId(),
            displayName: certificateName(e.user.displayName, e.user.certNameConsent),
            snapshot: snapshot,
          },
        });
        break;
      } catch (err) {
        if (
          !(err instanceof Prisma.PrismaClientKnownRequestError) ||
          err.code !== 'P2002' ||
          i >= 2
        )
          throw err;
        // Another request for this enrollment won the race: return its certificate.
        const existing = await this.prisma.certificate.findUnique({ where: { enrollmentId } });
        if (existing) return this.view(existing.publicId);
      }
    }
    await this.audit.log({
      actorId: user.id,
      action: 'certificate.issued',
      subjectType: 'certificate',
      subjectId: cert.id,
    });
    return this.view(cert.publicId);
  }

  async mine(enrollmentId: string, user: AuthUser) {
    await this.progress.ownEnrollment(enrollmentId, user);
    const c = await this.prisma.certificate.findUnique({
      where: { enrollmentId },
      select: { publicId: true },
    });
    return c ? this.view(c.publicId) : null;
  }

  /** Public verification page data. Only what the learner agreed to show (name per consent). */
  async view(publicId: string) {
    const c = await this.prisma.certificate.findUnique({ where: { publicId } });
    if (!c) throw AppException.notFound();
    return {
      id: c.id,
      publicId: c.publicId,
      displayName: c.displayName,
      issuedAt: c.issuedAt,
      valid: c.revokedAt === null,
      revokedAt: c.revokedAt,
      revokedReason: c.revokedReason,
      snapshot: c.snapshot,
      learningGain: await gainFor(this.prisma, c.enrollmentId),
    };
  }

  async revoke(id: string, reason: string, user: AuthUser) {
    const c = await this.prisma.certificate.findUnique({
      where: { id },
      select: {
        id: true,
        publicId: true,
        revokedAt: true,
        enrollment: {
          select: {
            cohort: { select: { institutionId: true } },
            track: { select: { institutionId: true } },
          },
        },
      },
    });
    if (!c) throw AppException.notFound();
    const inst = c.enrollment.cohort?.institutionId ?? c.enrollment.track.institutionId;
    const allowed = inst ? await this.access.isStaffOf(inst, user) : user.isPlatformAdmin;
    if (!allowed) throw AppException.notFound();
    if (c.revokedAt) throw new AppException('CERTIFICATE_REVOKED', HttpStatus.CONFLICT);
    await this.prisma.certificate.update({
      where: { id },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    await this.audit.log({
      actorId: user.id,
      action: 'certificate.revoked',
      subjectType: 'certificate',
      subjectId: id,
      meta: { reason },
    });
    return this.view(c.publicId);
  }
}
