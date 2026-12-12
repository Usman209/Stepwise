import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { JobQueueService } from '../jobs/job-queue.service';
import type { GithubConfigDto, QuizConfigDto, UrlConfigDto } from '../checks/check-configs';
import {
  CheckResult,
  gradeQuiz,
  parseGithubRepo,
  GithubCache,
  runGithubCheck,
  runUrlCheck,
} from '../checks/validators';
import { CheckInputDto, validQuizAnswers } from './dto/learning.dto';
import { canStartCheck } from './learning-policy';
import { ProgressService } from './progress.service';

const JOB = 'run-check';
/** A queued/running check older than this is treated as lost (worker crash) and may be retried. */
const STALE_MS = 5 * 60_000;

const runSelect = {
  id: true,
  checkType: true,
  status: true,
  result: true,
  createdAt: true,
  finishedAt: true,
} satisfies Prisma.CheckRunSelect;

@Injectable()
export class CheckRunsService implements OnModuleInit {
  private readonly logger = new Logger(CheckRunsService.name);
  private readonly githubCache = new GithubCache();

  constructor(
    private readonly prisma: PrismaService,
    private readonly progress: ProgressService,
    private readonly jobs: JobQueueService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    this.jobs.register<{ runId: string }>('checks', JOB, (d) => this.process(d.runId));
  }

  async start(enrollmentId: string, stepId: string, dto: CheckInputDto, user: AuthUser) {
    const run = await this.prisma.$transaction(async (tx) => {
      const ctx = await this.progress.lockContext(tx, enrollmentId, stepId, user);
      let state = ctx.progress.state;
      if (state === 'checking') state = await this.recoverStale(tx, ctx.progress.id);

      const ok = canStartCheck(state, ctx.progress.attemptCount, ctx.step.checkType, 'check');
      if (!ok.ok) throw new AppException(ok.code, HttpStatus.CONFLICT);

      const input = this.inputFor(ctx.step.checkType, dto);
      if (ctx.step.checkType === 'quiz') {
        // Graded inline: no network, nothing to wait for.
        const result = gradeQuiz(
          ctx.step.checkConfig as QuizConfigDto,
          input.answers as number[][],
        );
        const r = await tx.checkRun.create({
          data: {
            progressId: ctx.progress.id,
            checkType: 'quiz',
            status: result.outcome === 'passed' ? 'passed' : 'failed',
            input: input as Prisma.InputJsonValue,
            result: result.summary as Prisma.InputJsonValue,
            startedAt: new Date(),
            finishedAt: new Date(),
          },
          select: runSelect,
        });
        await this.progress.applyCheckOutcome(tx, ctx.progress.id, result.outcome);
        return r;
      }
      const r = await tx.checkRun.create({
        data: {
          progressId: ctx.progress.id,
          checkType: ctx.step.checkType,
          input: input as Prisma.InputJsonValue,
        },
        select: runSelect,
      });
      await tx.stepProgress.update({
        where: { id: ctx.progress.id },
        data: { state: 'checking', lastActivityAt: new Date() },
      });
      return r;
    });

    if (run.status === 'queued') {
      try {
        await this.jobs.enqueue('checks', JOB, { runId: run.id }, { jobId: run.id });
      } catch (e) {
        this.logger.error({ runId: run.id, err: (e as Error).message }, 'Could not enqueue check');
        await this.finish(run.id, { outcome: 'error', summary: { reason: 'QUEUE_UNAVAILABLE' } });
        return this.getRun(run.id, user);
      }
    }
    return run;
  }

  /** Validates the learner input for this check type; stores only what the check needs. */
  private inputFor(type: string, dto: CheckInputDto): Record<string, unknown> {
    const bad = (field: string) =>
      new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, [
        { field, issues: ['required'] },
      ]);
    switch (type) {
      case 'quiz':
        if (!validQuizAnswers(dto.answers)) throw bad('answers');
        return { answers: dto.answers };
      case 'url':
        if (!dto.url) throw bad('url');
        return { url: dto.url };
      case 'github':
        if (!dto.repoUrl || !parseGithubRepo(dto.repoUrl)) throw bad('repoUrl');
        return { repoUrl: dto.repoUrl };
      default:
        throw new AppException('CHECK_TYPE_MISMATCH', HttpStatus.CONFLICT);
    }
  }

  /** If the last automated run was lost, close it as an error so the learner isn't stuck forever. */
  private async recoverStale(tx: Prisma.TransactionClient, progressId: string) {
    const last = await tx.checkRun.findFirst({
      where: { progressId, status: { in: ['queued', 'running'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });
    if (!last || Date.now() - last.createdAt.getTime() < STALE_MS) return 'checking' as const;
    await tx.checkRun.update({
      where: { id: last.id },
      data: { status: 'error', result: { reason: 'TIMED_OUT' }, finishedAt: new Date() },
    });
    await this.progress.applyCheckOutcome(tx, progressId, 'error');
    return 'attempted' as const;
  }

  async getRun(runId: string, user: AuthUser) {
    const run = await this.prisma.checkRun.findUnique({
      where: { id: runId },
      select: { ...runSelect, progress: { select: { enrollment: { select: { userId: true } } } } },
    });
    if (!run || run.progress.enrollment.userId !== user.id) throw AppException.notFound();
    const { progress: _p, ...rest } = run;
    return rest;
  }

  /** Job handler. Idempotent: only a queued run is claimed, and only once. */
  async process(runId: string) {
    const claimed = await this.prisma.checkRun.updateMany({
      where: { id: runId, status: 'queued' },
      data: { status: 'running', startedAt: new Date() },
    });
    if (claimed.count !== 1) return;
    const run = await this.prisma.checkRun.findUniqueOrThrow({
      where: { id: runId },
      select: {
        checkType: true,
        input: true,
        progress: { select: { step: { select: { checkConfig: true } } } },
      },
    });
    const cfg = run.progress.step.checkConfig;
    const input = run.input as { url?: string; repoUrl?: string };
    const c = this.config.checks;
    let result: CheckResult;
    try {
      result =
        run.checkType === 'url'
          ? await runUrlCheck(cfg as unknown as UrlConfigDto, input.url ?? '', {
              allowedPorts: c.urlPorts,
              allowPrivate: c.urlAllowPrivate,
            })
          : await runGithubCheck(cfg as unknown as GithubConfigDto, input.repoUrl ?? '', {
              apiUrl: c.githubApiUrl,
              token: c.githubToken,
              cache: this.githubCache,
            });
    } catch (e) {
      this.logger.warn({ runId, err: (e as Error).message }, 'Check crashed');
      result = { outcome: 'error', summary: { reason: 'CHECK_FAILED_TO_RUN' } };
    }
    await this.finish(runId, result);
  }

  private async finish(runId: string, result: CheckResult) {
    await this.prisma.$transaction(async (tx) => {
      const run = await tx.checkRun.findUniqueOrThrow({
        where: { id: runId },
        select: { progressId: true, status: true },
      });
      if (run.status !== 'queued' && run.status !== 'running') return;
      await tx.$queryRaw`SELECT id FROM step_progress WHERE id = ${run.progressId}::uuid FOR UPDATE`;
      await tx.checkRun.update({
        where: { id: runId },
        data: {
          status: result.outcome,
          result: result.summary as Prisma.InputJsonValue,
          finishedAt: new Date(),
        },
      });
      const p = await tx.stepProgress.findUniqueOrThrow({
        where: { id: run.progressId },
        select: { state: true },
      });
      // Only the run that put the step into "checking" may move it on.
      if (p.state === 'checking')
        await this.progress.applyCheckOutcome(tx, run.progressId, result.outcome);
    });
  }
}
