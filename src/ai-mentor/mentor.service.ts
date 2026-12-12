import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Locale } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { localize, type LText } from '../common/i18n/ltext';
import { AI_PROVIDER, AiError, AiProvider } from '../ai/ai-provider';
import { PromptRegistry } from '../ai/prompt-registry.service';
import { canChat, canRequestHint } from '../learning/learning-policy';
import { ProgressService, StepContext } from '../learning/progress.service';
import { AiBudgetService } from './ai-budget.service';
import {
  GuardReason,
  HINT_GUARD,
  guardMentorOutput,
  sanitizeLearnerText,
  wrapLearnerInput,
} from './guardrails';

const HINT_SCHEMA = {
  type: 'object',
  properties: { hint: { type: 'string', description: 'The hint shown to the learner' } },
  required: ['hint'],
  additionalProperties: false,
};
const CHAT_SCHEMA = {
  type: 'object',
  properties: { reply: { type: 'string' } },
  required: ['reply'],
  additionalProperties: false,
};
const CHAT_HISTORY = 10;

/** Model output fields are untrusted: anything but a string counts as empty. */
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const langName = (l: Locale) => (l === 'ur' ? 'Urdu' : 'English');

/** Step context for the model: task, planted problems, hints up to `upToLevel`. Never solution markers. */
function stepBrief(ctx: StepContext, upToHint: number): string[] {
  const t = (v: LText) => localize(v, 'en');
  const lines = [`Step: ${t(ctx.step.title)}`, `Task:\n${t(ctx.step.task)}`];
  ctx.step.plantedProblems?.forEach((p, i) =>
    lines.push(`Planted problem ${i + 1}: ${t(p.title)} (the learner sees: ${t(p.symptom)})`),
  );
  ctx.step.hints
    .slice(0, upToHint)
    .forEach((h, i) => lines.push(`Teacher hint ${i + 1} (level ${h.level}): ${t(h.text)}`));
  return lines;
}

@Injectable()
export class MentorService {
  private readonly logger = new Logger(MentorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly progress: ProgressService,
    private readonly budget: AiBudgetService,
    private readonly prompts: PromptRegistry,
    private readonly config: AppConfig,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
  ) {}

  /**
   * Consumes one hint (A10) and returns the next level of the authored ladder. With a question,
   * the mentor rephrases that hint for the learner; if the AI is unavailable, over budget, or its
   * output fails the guard twice, the learner still gets the authored hint.
   */
  async requestHint(
    enrollmentId: string,
    stepId: string,
    question: string | undefined,
    user: AuthUser,
  ) {
    // 1. Gate and consume the hint under a row lock, so parallel requests can't exceed the limit.
    const { ctx, hint, level } = await this.prisma.$transaction(async (tx) => {
      const ctx = await this.progress.lockContext(tx, enrollmentId, stepId, user);
      const ok = canRequestHint({
        state: ctx.progress.state,
        mode: ctx.mode,
        attemptCount: ctx.progress.attemptCount,
        hintsUsed: ctx.progress.hintsUsed,
        limit: ctx.hintLimit,
      });
      if (!ok.ok) throw new AppException(ok.code, HttpStatus.CONFLICT);
      const authored = ctx.step.hints[ok.next - 1];
      const cleanQ = question ? sanitizeLearnerText(question) : '';
      const hint = await tx.hintRequest.create({
        data: {
          progressId: ctx.progress.id,
          level: authored.level,
          learnerQuestion: cleanQ || null,
          shown: localize(authored.text, ctx.locale),
          source: 'authored',
        },
      });
      await tx.stepProgress.update({
        where: { id: ctx.progress.id },
        data: { hintsUsed: { increment: 1 }, lastActivityAt: new Date() },
      });
      return { ctx, hint, level: ok.next };
    });

    const base = {
      id: hint.id,
      level: hint.level,
      hintsUsed: ctx.progress.hintsUsed + 1,
      hintLimit: ctx.hintLimit,
    };
    const authoredResult = { ...base, shown: hint.shown, source: 'authored' as const };

    // 2. No question: the authored hint is the answer. No model call, no cost.
    if (!hint.learnerQuestion) return authoredResult;
    if (!(await this.budget.hasRoom(user.id)))
      return { ...authoredResult, aiSkipped: 'budget' as const };

    // 3. Ask the mentor to rephrase; guard the output; retry once; else fall back.
    const lastAttempt = await this.prisma.attempt.findFirst({
      where: { progressId: ctx.progress.id },
      orderBy: { createdAt: 'desc' },
      select: { description: true },
    });
    const prompt = await this.prompts.get('mentor.hint');
    const userMsg = [
      ...stepBrief(ctx, level),
      `The learner is at hint level ${level} of ${ctx.hintLimit}. Base your answer on teacher hint ${level}.`,
      lastAttempt
        ? `Learner's latest attempt (their words):\n${wrapLearnerInput(lastAttempt.description)}`
        : '',
      `Learner's question:\n${wrapLearnerInput(hint.learnerQuestion)}`,
      `Reply in ${langName(ctx.locale)}.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    let lastReason: GuardReason | null = null;
    for (let tryNo = 1; tryNo <= 2; tryNo++) {
      let text: string;
      let usage: { inputTokens: number; outputTokens: number };
      let model: string;
      try {
        const res = await this.ai.generateJson({
          purpose: 'mentor.hint',
          model: this.config.ai.mentorModel,
          system: prompt.template,
          user: userMsg,
          schema: HINT_SCHEMA,
          maxTokens: 2048,
          effort: 'low',
          timeoutMs: this.config.ai.mentorTimeoutMs,
          meta: { level },
        });
        text = str((res.json as { hint?: unknown } | null)?.hint);
        usage = res.usage;
        model = res.model;
      } catch (e) {
        this.logger.warn(
          { kind: e instanceof AiError ? e.kind : 'unknown' },
          'Mentor hint failed; using authored hint',
        );
        return { ...authoredResult, aiSkipped: 'unavailable' as const };
      }
      await this.budget.charge(user.id, usage);

      lastReason = guardMentorOutput(text, {
        ...HINT_GUARD,
        solutionMarkers: ctx.step.solutionMarkers,
      });
      // Every model reply is kept for teacher audit, including the ones the guard blocked.
      const msg = await this.prisma.aiMessage.create({
        data: {
          progressId: ctx.progress.id,
          kind: 'hint',
          role: 'mentor',
          content: text,
          promptKey: prompt.key,
          promptVersion: prompt.version,
          model,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          guardTriggered: lastReason !== null,
        },
      });
      this.logger.log(
        {
          promptKey: prompt.key,
          promptVersion: prompt.version,
          model,
          guard: lastReason,
          try: tryNo,
          ...usage,
        },
        'Mentor hint',
      );
      if (!lastReason) {
        await this.prisma.hintRequest.update({
          where: { id: hint.id },
          data: { shown: text, source: 'ai', aiMessageId: msg.id },
        });
        return { ...base, shown: text, source: 'ai' as const };
      }
    }
    return { ...authoredResult, aiSkipped: 'guard' as const, guardReason: lastReason };
  }

  async chatHistory(enrollmentId: string, stepId: string, user: AuthUser) {
    const ctx = await this.progress.readContext(enrollmentId, stepId, user);
    return this.prisma.aiMessage.findMany({
      where: { progressId: ctx.progress.id, kind: 'chat' },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, role: true, content: true, createdAt: true },
    });
  }

  /** Free-form mentor chat; only when the teacher enabled full AI for the step. */
  async chat(enrollmentId: string, stepId: string, message: string, user: AuthUser) {
    const ctx = await this.progress.readContext(enrollmentId, stepId, user);
    const ok = canChat(ctx.progress.state, ctx.mode, ctx.progress.attemptCount);
    if (!ok.ok) throw new AppException(ok.code, HttpStatus.CONFLICT);
    if (!(await this.budget.hasRoom(user.id))) {
      throw new AppException('AI_BUDGET_EXCEEDED', HttpStatus.TOO_MANY_REQUESTS);
    }
    const clean = sanitizeLearnerText(message);
    if (!clean)
      throw new AppException('VALIDATION_FAILED', HttpStatus.BAD_REQUEST, [
        { field: 'message', issues: ['empty'] },
      ]);

    const history = await this.prisma.aiMessage.findMany({
      where: { progressId: ctx.progress.id, kind: 'chat', role: { in: ['learner', 'mentor'] } },
      orderBy: { createdAt: 'desc' },
      take: CHAT_HISTORY,
      select: { role: true, content: true },
    });
    const prompt = await this.prompts.get('mentor.chat');
    const transcript = history
      .reverse()
      .map((m) =>
        m.role === 'learner' ? `Learner: ${wrapLearnerInput(m.content)}` : `Mentor: ${m.content}`,
      )
      .join('\n');
    const userMsg = [
      ...stepBrief(ctx, ctx.step.hints.length),
      transcript ? `Conversation so far:\n${transcript}` : '',
      `New message from the learner:\n${wrapLearnerInput(clean)}`,
      `Reply in ${langName(ctx.locale)}.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const learnerMsg = await this.prisma.aiMessage.create({
      data: { progressId: ctx.progress.id, kind: 'chat', role: 'learner', content: clean },
      select: { id: true, role: true, content: true, createdAt: true },
    });
    let res;
    try {
      res = await this.ai.generateJson({
        purpose: 'mentor.chat',
        model: this.config.ai.mentorModel,
        system: prompt.template,
        user: userMsg,
        schema: CHAT_SCHEMA,
        maxTokens: 4096,
        effort: 'low',
        timeoutMs: this.config.ai.mentorTimeoutMs,
      });
    } catch (e) {
      this.logger.warn({ kind: e instanceof AiError ? e.kind : 'unknown' }, 'Mentor chat failed');
      throw new AppException('AI_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    }
    await this.budget.charge(user.id, res.usage);
    const reply = str((res.json as { reply?: unknown } | null)?.reply);
    const mentorMsg = await this.prisma.aiMessage.create({
      data: {
        progressId: ctx.progress.id,
        kind: 'chat',
        role: reply ? 'mentor' : 'system_refusal',
        content: reply,
        promptKey: prompt.key,
        promptVersion: prompt.version,
        model: res.model,
        inputTokens: res.usage.inputTokens,
        outputTokens: res.usage.outputTokens,
      },
      select: { id: true, role: true, content: true, createdAt: true },
    });
    await this.prisma.stepProgress.update({
      where: { id: ctx.progress.id },
      data: { lastActivityAt: new Date() },
    });
    return { learner: learnerMsg, mentor: mentorMsg };
  }
}
