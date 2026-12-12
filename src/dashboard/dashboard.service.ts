import { HttpStatus, Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { localize, type LText } from '../common/i18n/ltext';
import { JobQueueService } from '../jobs/job-queue.service';
import { AI_PROVIDER, AiProvider } from '../ai/ai-provider';
import { PromptRegistry } from '../ai/prompt-registry.service';
import { CohortAccessService } from '../cohorts/cohort-access.service';
import { hintLimit } from '../learning/learning-policy';
import { sanitizeLearnerText } from '../ai-mentor/guardrails';
import { StuckReason, stuckReasons } from './stuck';

const RETEACH_PROMPT = 'dashboard.reteach';
const RETEACH_JOB = 'reteach';
/** Only steps where at least this many learners struggle: aggregate patterns, never one person. */
const RETEACH_MIN_LEARNERS = 2;
const RETEACH_MAX_STEPS = 3;
const RETEACH_SCHEMA = {
  type: 'object',
  properties: {
    suggestion: {
      type: 'string',
      description: 'A short plan for re-teaching this step to the class',
    },
  },
  required: ['suggestion'],
  additionalProperties: false,
};

interface StuckRow {
  enrollmentId: string;
  displayName: string;
  step: { id: string; title: unknown; sequence: number };
  reasons: StuckReason[];
  attempts: number;
  hintsUsed: number;
  failedChecks: number;
  lastActivityAt: Date | null;
}

@Injectable()
export class DashboardService implements OnModuleInit {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CohortAccessService,
    private readonly audit: AuditService,
    private readonly jobs: JobQueueService,
    private readonly prompts: PromptRegistry,
    private readonly config: AppConfig,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
  ) {}

  onModuleInit() {
    this.jobs.register<{ cohortId: string; actorId: string }>('ai', RETEACH_JOB, (d) =>
      this.processReteach(d),
    );
  }

  /** Learners x steps: where everyone is. Step headers come from the cohort's track. */
  async progress(cohortId: string, user: AuthUser) {
    const cohort = await this.access.requireStaff(cohortId, user);
    const steps = await this.prisma.step.findMany({
      where: { project: { trackId: cohort.trackId } },
      orderBy: [{ project: { position: 'asc' } }, { position: 'asc' }],
      select: { id: true, title: true, checkType: true },
    });
    const enrollments = await this.prisma.enrollment.findMany({
      where: { cohortId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        status: true,
        completedAt: true,
        user: { select: { displayName: true } },
        groupMember: { select: { group: { select: { id: true, name: true } } } },
        steps: { orderBy: { sequence: 'asc' }, select: { sequence: true, state: true } },
      },
    });
    return {
      steps: steps.map((s, i) => ({
        sequence: i + 1,
        id: s.id,
        title: s.title,
        checkType: s.checkType,
      })),
      learners: enrollments.map((e) => ({
        enrollmentId: e.id,
        displayName: e.user.displayName,
        status: e.status,
        completedAt: e.completedAt,
        group: e.groupMember?.group ?? null,
        passed: e.steps.filter((s) => s.state === 'passed').length,
        states: e.steps.map((s) => s.state),
      })),
    };
  }

  private async stuckRows(cohortId: string, now = new Date()): Promise<StuckRow[]> {
    const rows = await this.prisma.stepProgress.findMany({
      where: {
        enrollment: { cohortId, status: 'active' },
        state: { in: ['available', 'attempted'] },
      },
      select: {
        enrollmentId: true,
        sequence: true,
        state: true,
        attemptCount: true,
        hintsUsed: true,
        failedChecks: true,
        lastActivityAt: true,
        enrollment: { select: { user: { select: { displayName: true } } } },
        step: {
          select: {
            id: true,
            title: true,
            task: true,
            checkType: true,
            maxHints: true,
            hints: true,
          },
        },
      },
    });
    return rows
      .map((r) => ({
        enrollmentId: r.enrollmentId,
        displayName: r.enrollment.user.displayName,
        step: { id: r.step.id, title: r.step.title, sequence: r.sequence },
        reasons: stuckReasons(
          {
            ...r,
            hintLimit: hintLimit(
              r.step.checkType,
              r.step.maxHints,
              (r.step.hints as unknown[]).length,
            ),
          },
          now,
        ),
        attempts: r.attemptCount,
        hintsUsed: r.hintsUsed,
        failedChecks: r.failedChecks,
        lastActivityAt: r.lastActivityAt,
      }))
      .filter((r) => r.reasons.length > 0);
  }

  /** "Needs attention": signals that a learner may want help. Never a grade, never a cheating flag. */
  async stuck(cohortId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const rows = await this.stuckRows(cohortId);
    return rows.sort(
      (a, b) => b.reasons.length - a.reasons.length || a.step.sequence - b.step.sequence,
    );
  }

  /** The learner's process, step by step. Every view is audited: this is personal data. */
  async evidence(cohortId: string, enrollmentId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const e = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, cohortId },
      select: {
        id: true,
        status: true,
        createdAt: true,
        completedAt: true,
        user: { select: { displayName: true } },
        steps: {
          where: { state: { not: 'locked' } },
          orderBy: { sequence: 'asc' },
          select: {
            sequence: true,
            state: true,
            attemptCount: true,
            hintsUsed: true,
            failedChecks: true,
            passedAt: true,
            timedStartedAt: true,
            step: { select: { id: true, title: true, checkType: true } },
            attempts: {
              orderBy: { createdAt: 'asc' },
              select: { description: true, artifacts: true, createdAt: true },
            },
            hints: {
              orderBy: { createdAt: 'asc' },
              select: { level: true, learnerQuestion: true, source: true, createdAt: true },
            },
            aiMessages: {
              where: { kind: 'chat' },
              orderBy: { createdAt: 'asc' },
              select: { role: true, content: true, guardTriggered: true, createdAt: true },
            },
            checkRuns: {
              orderBy: { createdAt: 'asc' },
              select: { status: true, result: true, createdAt: true },
            },
            submissions: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true,
                body: true,
                url: true,
                status: true,
                elapsedSec: true,
                createdAt: true,
                reviews: {
                  select: { reviewerType: true, decision: true, feedback: true, createdAt: true },
                },
              },
            },
          },
        },
        assessments: {
          select: {
            score: true,
            late: true,
            submittedAt: true,
            assessment: { select: { kind: true } },
          },
        },
      },
    });
    if (!e) throw AppException.notFound();
    await this.audit.log({
      actorId: user.id,
      action: 'learner.evidence_viewed',
      subjectType: 'enrollment',
      subjectId: e.id,
      meta: { cohortId },
    });
    return e;
  }

  // ───────────── re-teach suggestions (AI suggests, teacher decides) ─────────────

  async requestReteach(cohortId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const steps = this.reteachCandidates(await this.stuckRows(cohortId));
    if (!steps.length) return { queued: false, steps: 0 };
    await this.jobs.enqueue(
      'ai',
      RETEACH_JOB,
      { cohortId, actorId: user.id },
      { jobId: `reteach-${cohortId}-${randomUUID()}`, attempts: 1 },
    );
    return { queued: true, steps: steps.length };
  }

  private reteachCandidates(rows: StuckRow[]) {
    const byStep = new Map<string, StuckRow[]>();
    rows.forEach((r) => byStep.set(r.step.id, [...(byStep.get(r.step.id) ?? []), r]));
    return [...byStep.values()]
      .filter((g) => g.length >= RETEACH_MIN_LEARNERS)
      .sort((a, b) => b.length - a.length)
      .slice(0, RETEACH_MAX_STEPS);
  }

  private async processReteach({ cohortId, actorId }: { cohortId: string; actorId: string }) {
    const groups = this.reteachCandidates(await this.stuckRows(cohortId));
    if (!groups.length) return;
    const prompt = await this.prompts.get(RETEACH_PROMPT);
    for (const g of groups) {
      const stepId = g[0].step.id;
      const open = await this.prisma.reteachSuggestion.count({
        where: { cohortId, stepId, status: 'proposed' },
      });
      if (open) continue;
      const step = await this.prisma.step.findUniqueOrThrow({
        where: { id: stepId },
        select: { title: true, task: true, plantedProblems: true },
      });
      const count = (r: StuckReason) => g.filter((x) => x.reasons.includes(r)).length;
      const avg = (f: (x: StuckRow) => number) =>
        Math.round((g.reduce((n, x) => n + f(x), 0) / g.length) * 10) / 10;
      // Aggregates only: step content and counts. No names, no learner text.
      const userMsg = [
        `Step: ${localize(step.title as unknown as LText, 'en')}`,
        `Task:\n${localize(step.task as unknown as LText, 'en')}`,
        ...(step.plantedProblems as unknown as { title: LText }[]).map(
          (p, i) => `Planted problem ${i + 1}: ${localize(p.title, 'en')}`,
        ),
        `Learners struggling on this step: ${g.length}`,
        `Average attempts: ${avg((x) => x.attempts)}; average hints used: ${avg((x) => x.hintsUsed)}; average failed checks: ${avg((x) => x.failedChecks)}`,
        `Signals: many attempts ${count('many_attempts')}, hints exhausted ${count('hints_exhausted')}, failed checks ${count('failed_checks')}, inactive ${count('inactive')}`,
      ].join('\n');
      try {
        const res = await this.ai.generateJson({
          purpose: RETEACH_PROMPT,
          model: this.config.ai.authoringModel,
          system: prompt.template,
          user: userMsg,
          schema: RETEACH_SCHEMA,
          maxTokens: 4096,
          effort: 'low',
          timeoutMs: this.config.ai.authoringTimeoutMs,
          meta: { learners: g.length },
        });
        const raw = (res.json as { suggestion?: unknown } | null)?.suggestion;
        const text = typeof raw === 'string' ? sanitizeLearnerText(raw, 3000).trim() : '';
        if (!text) continue;
        const s = await this.prisma.reteachSuggestion.create({
          data: {
            cohortId,
            stepId,
            learnerCount: g.length,
            suggestion: text,
            promptKey: prompt.key,
            promptVersion: prompt.version,
            model: res.model,
          },
        });
        await this.audit.log({
          actorId,
          action: 'reteach.suggested',
          subjectType: 'reteach_suggestion',
          subjectId: s.id,
          meta: { cohortId, stepId, learners: g.length },
        });
      } catch (err) {
        this.logger.warn(
          { cohortId, stepId, err: (err as Error).message },
          'reteach suggestion failed',
        );
      }
    }
  }

  async listReteach(cohortId: string, user: AuthUser) {
    await this.access.requireStaff(cohortId, user);
    const rows = await this.prisma.reteachSuggestion.findMany({
      where: { cohortId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const steps = await this.prisma.step.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.stepId))] } },
      select: { id: true, title: true },
    });
    const title = new Map(steps.map((s) => [s.id, s.title]));
    return rows.map((r) => ({ ...r, stepTitle: title.get(r.stepId) ?? null }));
  }

  async decideReteach(id: string, status: 'approved' | 'dismissed', user: AuthUser) {
    const s = await this.prisma.reteachSuggestion.findUnique({
      where: { id },
      select: { cohortId: true, status: true },
    });
    if (!s) throw AppException.notFound();
    await this.access.requireStaff(s.cohortId, user);
    if (s.status !== 'proposed')
      throw new AppException('ALREADY_DECIDED', HttpStatus.CONFLICT, { status: s.status });
    const updated = await this.prisma.reteachSuggestion.update({
      where: { id },
      data: { status, decidedById: user.id, decidedAt: new Date() },
    });
    await this.audit.log({
      actorId: user.id,
      action: `reteach.${status}`,
      subjectType: 'reteach_suggestion',
      subjectId: id,
    });
    return updated;
  }
}
