import { HttpStatus, Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import type { LText } from '../common/i18n/ltext';
import { JobQueueService } from '../jobs/job-queue.service';
import { AI_PROVIDER, AiError, AiProvider } from '../ai/ai-provider';
import { PromptRegistry } from '../ai/prompt-registry.service';
import { ContentAccessService } from '../content/content-access.service';
import { mergeOrigin, stepCreateData } from '../content/curriculum.service';
import { AiDraftRequestDto, parseDraft, TRACK_DRAFT_SCHEMA } from './draft-schema';

const PROMPT_KEY = 'authoring.track_draft';
const JOB = 'draft-track';

interface DraftJobInput {
  brief: string;
  projectCount: number;
  stepsPerProject: number;
  includeUrdu: boolean;
}

/** Keeps the brief from closing its own wrapper tag (simple prompt-injection hygiene). */
export function wrapBrief(brief: string): string {
  return `<teacher_brief>\n${brief.replace(/<\/?teacher_brief>/gi, '')}\n</teacher_brief>`;
}

/**
 * AI drafting: generates projects and steps as DRAFT content marked aiGenerated.
 * Nothing reaches learners until a human confirms each step and a teacher approves the track.
 */
@Injectable()
export class AiAuthoringService implements OnModuleInit {
  private readonly logger = new Logger(AiAuthoringService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly jobs: JobQueueService,
    private readonly prompts: PromptRegistry,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
  ) {}

  onModuleInit() {
    this.jobs.register<{ jobId: string }>('ai', JOB, ({ jobId }) => this.process(jobId));
  }

  async request(trackId: string, dto: AiDraftRequestDto, user: AuthUser) {
    const access = await this.access.requireEdit(trackId, user);
    if (access.track.status !== 'draft')
      throw new AppException('CONTENT_LOCKED', HttpStatus.CONFLICT);

    const input: DraftJobInput = {
      brief: dto.brief,
      projectCount: dto.projectCount ?? 2,
      stepsPerProject: dto.stepsPerProject ?? 3,
      includeUrdu: dto.includeUrdu ?? false,
    };
    const job = await this.prisma.aiDraftJob.create({
      data: { trackId, requestedById: user.id, input: input as unknown as Prisma.InputJsonValue },
      select: { id: true, status: true, createdAt: true },
    });
    await this.audit.log({
      actorId: user.id,
      action: 'ai.draft_requested',
      subjectType: 'track',
      subjectId: trackId,
      meta: { jobId: job.id },
    });
    await this.jobs.enqueue('ai', JOB, { jobId: job.id }, { jobId: job.id, attempts: 1 });
    return job;
  }

  async getJob(jobId: string, user: AuthUser) {
    const job = await this.prisma.aiDraftJob.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        trackId: true,
        status: true,
        result: true,
        error: true,
        provider: true,
        model: true,
        promptKey: true,
        promptVersion: true,
        inputTokens: true,
        outputTokens: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
      },
    });
    if (!job) throw AppException.notFound();
    await this.access.requireEdit(job.trackId, user);
    return job;
  }

  /** Job handler. Idempotent: only a `queued` job is claimed. */
  async process(jobId: string): Promise<void> {
    const claimed = await this.prisma.aiDraftJob.updateMany({
      where: { id: jobId, status: 'queued' },
      data: { status: 'running', startedAt: new Date() },
    });
    if (claimed.count !== 1) return;

    const job = await this.prisma.aiDraftJob.findUniqueOrThrow({ where: { id: jobId } });
    const input = job.input as unknown as DraftJobInput;
    const fail = (error: Record<string, unknown>, extra: Prisma.AiDraftJobUpdateInput = {}) =>
      this.prisma.aiDraftJob.update({
        where: { id: jobId },
        data: {
          status: 'failed',
          finishedAt: new Date(),
          error: error as Prisma.InputJsonValue,
          ...extra,
        },
      });

    try {
      const track = await this.prisma.track.findUniqueOrThrow({
        where: { id: job.trackId },
        select: { title: true, subject: true, level: true, languages: true, status: true },
      });
      if (track.status !== 'draft') return void (await fail({ code: 'CONTENT_LOCKED' }));

      const prompt = await this.prompts.get(PROMPT_KEY);
      const user = [
        `Track title: ${(track.title as unknown as LText).en}`,
        `Subject: ${track.subject}`,
        `Level: ${track.level}`,
        `Write exactly ${input.projectCount} project(s), each with exactly ${input.stepsPerProject} step(s).`,
        input.includeUrdu
          ? 'Also fill the "ur" (Urdu) field of every text.'
          : 'Write English only; leave "ur" out.',
        wrapBrief(input.brief),
      ].join('\n');

      const res = await this.ai.generateJson({
        purpose: PROMPT_KEY,
        model: this.config.ai.authoringModel,
        system: prompt.template,
        user,
        schema: TRACK_DRAFT_SCHEMA,
        maxTokens: 64_000,
        effort: 'high',
        timeoutMs: this.config.ai.authoringTimeoutMs,
        meta: { projectCount: input.projectCount, stepsPerProject: input.stepsPerProject },
      });
      const usage = {
        provider: this.ai.name,
        model: res.model,
        promptKey: prompt.key,
        promptVersion: prompt.version,
        inputTokens: res.usage.inputTokens,
        outputTokens: res.usage.outputTokens,
      };

      const parsed = parseDraft(res.json, input);
      if (!parsed.ok)
        return void (await fail(
          { code: 'AI_OUTPUT_INVALID', issues: parsed.issues.slice(0, 50) },
          usage,
        ));

      const result = await this.prisma.$transaction(async (tx) => {
        await this.access.lockRow(tx, job.trackId);
        const t = await tx.track.findUniqueOrThrow({
          where: { id: job.trackId },
          select: { status: true, origin: true },
        });
        if (t.status !== 'draft') return null;
        const hadSteps =
          (await tx.step.count({ where: { project: { trackId: job.trackId } } })) > 0;
        const last = await tx.project.aggregate({
          where: { trackId: job.trackId },
          _max: { position: true },
        });
        let position = (last._max.position ?? -1) + 1;

        const projectIds: string[] = [];
        let stepCount = 0;
        for (const p of parsed.draft.projects) {
          const project = await tx.project.create({
            data: {
              trackId: job.trackId,
              position: position++,
              title: p.title as unknown as Prisma.InputJsonValue,
              goal: p.goal as unknown as Prisma.InputJsonValue,
            },
          });
          await tx.step.createMany({
            data: p.steps.map((s, i) => stepCreateData(s, project.id, i, true)),
          });
          projectIds.push(project.id);
          stepCount += p.steps.length;
        }
        await tx.track.update({
          where: { id: job.trackId },
          data: { origin: mergeOrigin(t.origin, 'ai_draft', hadSteps) },
        });
        return { projectIds, stepCount };
      });
      if (!result) return void (await fail({ code: 'CONTENT_LOCKED' }, usage));

      await this.prisma.aiDraftJob.update({
        where: { id: jobId },
        data: { status: 'succeeded', finishedAt: new Date(), result, ...usage },
      });
    } catch (err) {
      const code = err instanceof AiError ? `AI_${err.kind.toUpperCase()}` : 'INTERNAL';
      if (!(err instanceof AiError)) this.logger.error({ err, jobId }, 'AI draft job crashed');
      await fail({ code });
    }
  }
}
