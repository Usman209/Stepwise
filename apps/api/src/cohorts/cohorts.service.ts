import { HttpStatus, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { AiMode } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { AuditService } from '../audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { hashToken } from '../common/crypto/tokens';
import { CohortAccessService } from './cohort-access.service';
import {
  AI_MODES,
  AiOverridesDto,
  CreateCohortDto,
  JoinCodeDto,
  UpdateCohortDto,
  UpdateGroupDto,
  normalizeCode,
} from './dto/cohort.dto';
import { groupCount, rotateRoles, snakeDraft } from './grouping';

// No 0/O/1/I: codes are read aloud and typed on phones.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class CohortsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CohortAccessService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  private hashCode(code: string) {
    return hashToken(normalizeCode(code), this.config.jwt.refreshSecret);
  }

  async create(dto: CreateCohortDto, user: AuthUser) {
    await this.access.requireInstitutionStaff(dto.institutionId, user);
    const track = await this.prisma.track.findUnique({
      where: { id: dto.trackId },
      select: { status: true, institutionId: true },
    });
    // A class can run the platform catalog or its own institution's tracks.
    if (!track || (track.institutionId && track.institutionId !== dto.institutionId)) {
      throw AppException.notFound();
    }
    if (track.status !== 'published')
      throw new AppException('TRACK_NOT_PUBLISHED', HttpStatus.CONFLICT);
    const min = dto.groupSizeMin ?? 3;
    const max = Math.max(dto.groupSizeMax ?? 5, min);
    const cohort = await this.prisma.cohort.create({
      data: {
        institutionId: dto.institutionId,
        trackId: dto.trackId,
        name: dto.name,
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        groupSizeMin: min,
        groupSizeMax: max,
        createdById: user.id,
      },
    });
    await this.audit.log({
      actorId: user.id,
      action: 'cohort.created',
      subjectType: 'cohort',
      subjectId: cohort.id,
    });
    return this.get(cohort.id, user);
  }

  async listForInstitution(institutionId: string, user: AuthUser) {
    await this.access.requireInstitutionStaff(institutionId, user);
    const rows = await this.prisma.cohort.findMany({
      where: { institutionId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        startDate: true,
        archivedAt: true,
        track: { select: { id: true, title: true, revision: true } },
        _count: { select: { enrollments: true, groups: true } },
      },
    });
    return rows.map(({ _count, ...c }) => ({
      ...c,
      learners: _count.enrollments,
      groups: _count.groups,
    }));
  }

  async get(cohortId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const c = await this.prisma.cohort.findUniqueOrThrow({
      where: { id: cohortId },
      select: {
        id: true,
        institutionId: true,
        name: true,
        startDate: true,
        groupSizeMin: true,
        groupSizeMax: true,
        joinCodeExpiresAt: true,
        joinCodeHash: true,
        aiModeOverrides: true,
        archivedAt: true,
        createdAt: true,
        track: {
          select: {
            id: true,
            lineageId: true,
            revision: true,
            title: true,
            defaultAiMode: true,
            projects: {
              orderBy: { position: 'asc' },
              select: {
                id: true,
                title: true,
                steps: {
                  orderBy: { position: 'asc' },
                  select: { id: true, title: true, aiMode: true, checkType: true },
                },
              },
            },
          },
        },
        _count: { select: { enrollments: true } },
      },
    });
    const { joinCodeHash, _count, ...rest } = c;
    const joinCodeActive =
      !!joinCodeHash && !!c.joinCodeExpiresAt && c.joinCodeExpiresAt > new Date();
    return { ...rest, learners: _count.enrollments, joinCodeActive };
  }

  async update(cohortId: string, dto: UpdateCohortDto, user: AuthUser) {
    const c = await this.access.requireStaff(cohortId, user);
    const current = await this.prisma.cohort.findUniqueOrThrow({ where: { id: c.id } });
    const min = dto.groupSizeMin ?? current.groupSizeMin;
    const max = Math.max(dto.groupSizeMax ?? current.groupSizeMax, min);
    await this.prisma.cohort.update({
      where: { id: c.id },
      data: {
        name: dto.name,
        startDate: dto.startDate ? new Date(dto.startDate) : undefined,
        groupSizeMin: min,
        groupSizeMax: max,
      },
    });
    return this.get(cohortId, user);
  }

  /** New join code (replaces the old one). The plain code is returned once and only its hash is stored. */
  async newJoinCode(cohortId: string, dto: JoinCodeDto, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const raw = Array.from(
      { length: 8 },
      () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
    ).join('');
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const expiresAt = new Date(Date.now() + (dto.expiresInDays ?? 14) * 86_400_000);
    await this.prisma.cohort.update({
      where: { id: cohortId },
      data: { joinCodeHash: this.hashCode(code), joinCodeExpiresAt: expiresAt },
    });
    await this.audit.log({
      actorId: user.id,
      action: 'cohort.join_code',
      subjectType: 'cohort',
      subjectId: cohortId,
    });
    return { code, expiresAt };
  }

  /**
   * Learner joins a class with its code: becomes a learner of the institution and is enrolled in the
   * cohort's track revision. An existing self-paced enrollment in the same track joins the class as is.
   */
  async join(rawCode: string, user: AuthUser) {
    const cohort = await this.prisma.cohort.findUnique({
      where: { joinCodeHash: this.hashCode(rawCode) },
      select: {
        id: true,
        name: true,
        institutionId: true,
        trackId: true,
        joinCodeExpiresAt: true,
        archivedAt: true,
        track: { select: { lineageId: true } },
      },
    });
    if (
      !cohort ||
      cohort.archivedAt ||
      !cohort.joinCodeExpiresAt ||
      cohort.joinCodeExpiresAt < new Date()
    ) {
      throw new AppException('JOIN_CODE_INVALID', HttpStatus.NOT_FOUND);
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.membership.createMany({
        data: [{ userId: user.id, institutionId: cohort.institutionId, role: 'learner' }],
        skipDuplicates: true,
      });
      const existing = await tx.enrollment.findUnique({
        where: { userId_lineageId: { userId: user.id, lineageId: cohort.track.lineageId } },
        select: { id: true, cohortId: true },
      });
      if (existing) {
        if (existing.cohortId && existing.cohortId !== cohort.id) {
          throw new AppException('ENROLLED_IN_OTHER_COHORT', HttpStatus.CONFLICT);
        }
        await tx.enrollment.update({ where: { id: existing.id }, data: { cohortId: cohort.id } });
        return { enrollmentId: existing.id, cohort: { id: cohort.id, name: cohort.name } };
      }
      const steps = await tx.step.findMany({
        where: { project: { trackId: cohort.trackId } },
        orderBy: [{ project: { position: 'asc' } }, { position: 'asc' }],
        select: { id: true },
      });
      const e = await tx.enrollment.create({
        data: {
          userId: user.id,
          trackId: cohort.trackId,
          lineageId: cohort.track.lineageId,
          cohortId: cohort.id,
          steps: {
            create: steps.map((s, i) => ({
              stepId: s.id,
              sequence: i + 1,
              state: i === 0 ? ('available' as const) : ('locked' as const),
            })),
          },
        },
        select: { id: true },
      });
      return { enrollmentId: e.id, cohort: { id: cohort.id, name: cohort.name } };
    });
  }

  async setAiOverrides(cohortId: string, dto: AiOverridesDto, user: AuthUser) {
    const c = await this.access.requireStaff(cohortId, user);
    const stepIds = new Set(
      (
        await this.prisma.step.findMany({
          where: { project: { trackId: c.trackId } },
          select: { id: true },
        })
      ).map((s) => s.id),
    );
    const next = { ...(c.aiModeOverrides as Record<string, AiMode>) };
    for (const [stepId, mode] of Object.entries(dto.overrides)) {
      if (!stepIds.has(stepId) || (mode !== null && !AI_MODES.includes(mode))) {
        throw new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, [
          { field: `overrides.${stepId}`, issues: ['invalid'] },
        ]);
      }
      if (mode === null) delete next[stepId];
      else next[stepId] = mode;
    }
    await this.prisma.cohort.update({ where: { id: c.id }, data: { aiModeOverrides: next } });
    await this.audit.log({
      actorId: user.id,
      action: 'cohort.ai_overrides',
      subjectType: 'cohort',
      subjectId: c.id,
      meta: next,
    });
    return { aiModeOverrides: next };
  }

  // ───────────── Groups ─────────────

  async groups(cohortId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    return this.groupRows(cohortId);
  }

  private async groupRows(cohortId: string) {
    const groups = await this.prisma.group.findMany({
      where: { cohortId },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        externalChatUrl: true,
        members: {
          select: {
            enrollmentId: true,
            enrollment: { select: { user: { select: { id: true, displayName: true } } } },
          },
        },
        roles: { select: { projectId: true, enrollmentId: true, role: true } },
      },
    });
    return groups.map((g) => ({
      ...g,
      members: g.members.map((m) => ({ enrollmentId: m.enrollmentId, user: m.enrollment.user })),
    }));
  }

  /**
   * Replaces all groups with mixed-ability groups from pre-test scores (A8).
   * Teachers can then rename groups, move learners and add chat links.
   */
  async autoAssign(cohortId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const cohort = await this.prisma.cohort.findUniqueOrThrow({
      where: { id: cohortId },
      select: { groupSizeMin: true, groupSizeMax: true, track: { select: { lineageId: true } } },
    });
    const enrollments = await this.prisma.enrollment.findMany({
      where: { cohortId, status: { not: 'withdrawn' } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        assessments: {
          where: {
            assessment: { kind: 'pre', lineageId: cohort.track.lineageId },
            submittedAt: { not: null },
          },
          select: { score: true },
        },
      },
    });
    const learners = enrollments.map((e) => ({ id: e.id, score: e.assessments[0]?.score ?? null }));
    const k = groupCount(learners.length, cohort.groupSizeMin, cohort.groupSizeMax);
    const drafted = snakeDraft(learners, k);
    await this.prisma.$transaction(async (tx) => {
      await tx.group.deleteMany({ where: { cohortId } });
      for (const [i, members] of drafted.entries()) {
        await tx.group.create({
          data: {
            cohortId,
            name: `Group ${i + 1}`,
            members: { create: members.map((m) => ({ enrollmentId: m.id })) },
          },
        });
      }
    });
    await this.audit.log({
      actorId: user.id,
      action: 'cohort.groups_assigned',
      subjectType: 'cohort',
      subjectId: cohortId,
    });
    return this.groupRows(cohortId);
  }

  private async groupForStaff(groupId: string, user: AuthUser) {
    const g = await this.prisma.group.findUnique({
      where: { id: groupId },
      select: { id: true, cohortId: true },
    });
    if (!g) throw AppException.notFound();
    await this.access.requireStaff(g.cohortId, user);
    return g;
  }

  async updateGroup(groupId: string, dto: UpdateGroupDto, user: AuthUser) {
    const g = await this.groupForStaff(groupId, user);
    await this.prisma.group.update({
      where: { id: g.id },
      data: {
        name: dto.name,
        externalChatUrl:
          dto.externalChatUrl === undefined ? undefined : dto.externalChatUrl || null,
      },
    });
    return this.groupRows(g.cohortId);
  }

  /** Moves a learner into a group (teacher override). Role assignments for the old group are dropped. */
  async moveMember(groupId: string, enrollmentId: string, user: AuthUser) {
    const g = await this.groupForStaff(groupId, user);
    const e = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { cohortId: true },
    });
    if (!e || e.cohortId !== g.cohortId) throw AppException.notFound();
    await this.prisma.$transaction([
      this.prisma.groupRoleAssignment.deleteMany({ where: { enrollmentId } }),
      this.prisma.groupMember.upsert({
        where: { enrollmentId },
        create: { groupId: g.id, enrollmentId },
        update: { groupId: g.id },
      }),
    ]);
    return this.groupRows(g.cohortId);
  }

  /** Builder/reviewer/fixer per project, rotated so every member takes every role. */
  async rotateRoles(cohortId: string, user: AuthUser) {
    const c = await this.access.requireStaff(cohortId, user);
    const projects = await this.prisma.project.findMany({
      where: { trackId: c.trackId },
      orderBy: { position: 'asc' },
      select: { id: true },
    });
    const groups = await this.prisma.group.findMany({
      where: { cohortId },
      select: { id: true, members: { orderBy: { id: 'asc' }, select: { enrollmentId: true } } },
    });
    await this.prisma.$transaction(async (tx) => {
      await tx.groupRoleAssignment.deleteMany({ where: { group: { cohortId } } });
      for (const g of groups) {
        const rows = rotateRoles(
          g.members.map((m) => m.enrollmentId),
          projects.map((p) => p.id),
        );
        if (rows.length)
          await tx.groupRoleAssignment.createMany({
            data: rows.map((r) => ({ ...r, groupId: g.id })),
          });
      }
    });
    return this.groupRows(cohortId);
  }
}
