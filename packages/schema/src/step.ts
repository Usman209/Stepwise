import { z } from 'zod';
import {
  Id,
  LocalizedMedium,
  LocalizedShort,
  LocalizedText,
  SCHEMA_VERSION,
  flagDuplicates,
} from './common';
import { HandInConfig } from './hand-in';
import { CheckConfig } from './check';
import { PassRule, ruleParts } from './pass-rule';

/** practice: learning with AI help; graded: counts toward progress; no_ai_test: individual, timed, no AI. */
export const STEP_TYPES = ['practice', 'graded', 'no_ai_test'] as const;
export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const;
/** Learner AI assistant per step: full help (practice), hints only (graded), off (no-AI tests). */
export const AI_MODES = ['practice_full', 'graded_hint', 'disabled'] as const;
/** L1 free/local · L2 open-source stand-in for a paid tool · L3 learner's own free cloud account · L4 walkthrough only. */
export const TOOL_LEVELS = ['L1', 'L2', 'L3', 'L4'] as const;

const StepShape = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
  id: Id,
  type: z.enum(STEP_TYPES),
  difficulty: z.enum(DIFFICULTIES),
  title: LocalizedShort,
  instructions: LocalizedText,
  handIn: z.array(HandInConfig).min(1).max(10),
  checks: z.array(CheckConfig).max(20).default([]),
  passRule: PassRule,
  rubricId: Id.optional(),
  aiMode: z.enum(AI_MODES),
  /** Required for no_ai_test steps. */
  timeLimitMinutes: z.int().min(5).max(240).optional(),
  estimatedMinutes: z.int().min(1).max(600).optional(),
  toolLevel: z.enum(TOOL_LEVELS).optional(),

  // Teaching content carried over from the existing step template.
  /** Deliberate faults the learner must find and fix (0-2). */
  plantedProblems: z.array(LocalizedMedium).max(2).default([]),
  /** Hint ladder, revealed one at a time after an attempt. */
  hints: z.array(LocalizedMedium).max(5).default([]),
  /** Explanation unlocked after the step is passed. */
  why: LocalizedText.optional(),
  /** Teacher-only strings that give the answer away. Never shown to learners or sent to AI. */
  solutionMarkers: z.array(z.string().trim().min(3).max(500)).max(50).default([]),
});

type StepShape = z.infer<typeof StepShape>;

function crossCheck(step: StepShape, ctx: z.RefinementCtx) {
  const issue = (path: PropertyKey[], message: string) =>
    ctx.addIssue({ code: 'custom', path, message });

  flagDuplicates(
    ctx,
    step.handIn.map((h) => h.id),
    (i) => ['handIn', i, 'id'],
    'hand-in id',
  );
  const handIns = new Map(step.handIn.map((h) => [h.id, h]));

  step.checks.forEach((check, ci) => {
    const target = handIns.get(check.handInId);
    if (!target) return issue(['checks', ci, 'handInId'], `No hand-in with id "${check.handInId}"`);
    if (target.type !== check.type) {
      return issue(
        ['checks', ci, 'type'],
        `Hand-in "${target.id}" is ${target.type}, not ${check.type}`,
      );
    }
    if (check.type === 'multiple_choice' && target.type === 'multiple_choice') {
      const questions = new Map(target.questions.map((q) => [q.id, q]));
      flagDuplicates(
        ctx,
        check.answers.map((a) => a.questionId),
        (i) => ['checks', ci, 'answers', i, 'questionId'],
        'answer for question',
      );
      check.answers.forEach((a, ai) => {
        const q = questions.get(a.questionId);
        if (!q)
          return issue(
            ['checks', ci, 'answers', ai, 'questionId'],
            `No question "${a.questionId}"`,
          );
        const options = new Set(q.options.map((o) => o.id));
        a.correct.forEach((c, k) => {
          if (!options.has(c))
            issue(
              ['checks', ci, 'answers', ai, 'correct', k],
              `Question "${q.id}" has no option "${c}"`,
            );
        });
        if (!q.multiSelect && a.correct.length !== 1) {
          issue(
            ['checks', ci, 'answers', ai, 'correct'],
            `Single-choice question "${q.id}" needs exactly one correct option`,
          );
        }
      });
      const answered = new Set(check.answers.map((a) => a.questionId));
      const missing = target.questions.filter((q) => !answered.has(q.id)).map((q) => q.id);
      if (missing.length)
        issue(['checks', ci, 'answers'], `No answer key for: ${missing.join(', ')}`);
    }
    if (
      check.type === 'short_written' &&
      target.type === 'short_written' &&
      check.minWords !== undefined &&
      check.minWords > target.maxWords
    ) {
      issue(['checks', ci, 'minWords'], `Larger than the hand-in's maxWords (${target.maxWords})`);
    }
    if (check.type === 'file_upload' && target.type === 'file_upload') {
      if (check.minFiles > target.maxFiles)
        issue(
          ['checks', ci, 'minFiles'],
          `Larger than the hand-in's maxFiles (${target.maxFiles})`,
        );
      check.requireKinds?.forEach((k, i) => {
        if (!target.accept.includes(k))
          issue(['checks', ci, 'requireKinds', i], `The hand-in does not accept ${k}`);
      });
    }
  });

  const parts = ruleParts(step.passRule);
  const kinds = new Set(parts.map((p) => p.kind));
  const rulePath = (kind: string): PropertyKey[] =>
    step.passRule.kind === 'combined'
      ? ['passRule', 'all', parts.findIndex((p) => p.kind === kind), 'kind']
      : ['passRule', 'kind'];

  if (kinds.has('automatic')) {
    if (!step.checks.length)
      issue(rulePath('automatic'), 'An automatic pass rule needs at least one check');
    if (step.passRule.kind === 'automatic') {
      const checked = new Set(step.checks.map((c) => c.handInId));
      step.handIn.forEach((h, i) => {
        if (h.required && !checked.has(h.id)) {
          issue(
            ['handIn', i],
            `Nobody reviews required hand-in "${h.id}": add a check or a human pass rule`,
          );
        }
      });
    }
  }
  if (kinds.has('ai_auto')) {
    // Locked decision: AI auto-pass only on practice steps with full AI help.
    if (step.type !== 'practice')
      issue(rulePath('ai_auto'), 'AI auto-pass is allowed on practice steps only');
    if (step.aiMode !== 'practice_full')
      issue(['aiMode'], 'AI auto-pass needs aiMode "practice_full"');
  }
  if ((kinds.has('ai_auto') || kinds.has('peers')) && !step.rubricId) {
    issue(['rubricId'], 'Peer and AI review score against a rubric: set rubricId');
  }
  if (step.type === 'graded' && step.aiMode === 'practice_full') {
    issue(['aiMode'], 'Graded steps allow hints only ("graded_hint") or no AI ("disabled")');
  }
  if (step.type === 'no_ai_test') {
    if (step.aiMode !== 'disabled') issue(['aiMode'], 'No-AI tests must have aiMode "disabled"');
    // Locked decision: no-AI steps need a teacher's final approval.
    if (!kinds.has('teacher'))
      issue(
        ['passRule'],
        'No-AI tests need a teacher to approve (teacher or combined with teacher)',
      );
    if (step.timeLimitMinutes === undefined)
      issue(['timeLimitMinutes'], 'No-AI tests need a time limit');
  } else if (step.timeLimitMinutes !== undefined) {
    issue(['timeLimitMinutes'], 'Only no-AI tests have a time limit');
  }
}

export const StepDefinition = StepShape.superRefine(crossCheck);
export type StepDefinition = z.infer<typeof StepDefinition>;
/** Shape accepted as input (defaults not yet applied), e.g. what Studio sends. */
export type StepDefinitionInput = z.input<typeof StepDefinition>;
