import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  actorId: string | null;
  action: string; // e.g. "membership.roles_changed", "learner.evidence_viewed"
  subjectType: string;
  subjectId?: string | null;
  meta?: Prisma.InputJsonValue; // ids and enum values only, never personal data
  requestId?: string;
  /** Tenant of the subject (required inside withTenant: row-level security checks it). */
  tenantId?: string | null;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

/** Append-only audit trail. No update or delete methods on purpose. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx: Prisma.TransactionClient = this.prisma): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        subjectType: entry.subjectType,
        subjectId: entry.subjectId ?? null,
        meta: entry.meta,
        requestId: entry.requestId,
        tenantId: entry.tenantId ?? null,
        before: entry.before,
        after: entry.after,
      },
    });
  }
}
