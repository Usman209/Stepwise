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

/** Why an AI mode is not allowed for a step; the editor uses the same rule to grey options out. */
export type AiModeBlock =
  'graded_no_full_help' | 'no_ai_test_only_off' | 'ai_auto_pass_needs_full_help';
export const AI_MODE_BLOCK_MESSAGES: Record<AiModeBlock, string> = {
  graded_no_full_help: 'Graded steps allow hints only ("graded_hint") or no AI ("disabled")',
  no_ai_test_only_off: 'No-AI tests must have aiMode "disabled"',
  ai_auto_pass_needs_full_help: 'AI auto-pass needs aiMode "practice_full"',
};

/** Null if `mode` is allowed for a step of this type and pass rule, else the reason it is not. */
export function aiModeBlock(
  mode: (typeof AI_MODES)[number],
  step: { type: (typeof STEP_TYPES)[number]; aiAutoPass: boolean },
): AiModeBlock | null {
  if (step.type === 'no_ai_test') return mode === 'disabled' ? null : 'no_ai_test_only_off';
  if (step.type === 'graded' && mode === 'practice_full') return 'graded_no_full_help';
  if (step.aiAutoPass && mode !== 'practice_full') return 'ai_auto_pass_needs_full_help';
  return null;
}
/** L1 free/local · L2 open-source stand-in for a paid tool · L3 learner's own free cloud account · L4 walkthrough only. */
export const TOOL_LEVELS = ['L1', 'L2', 'L3', 'L4'] as const;

/** A deliberate fault the learner must find and fix. */
export const PlantedProblem = z.strictObject({
  title: LocalizedShort,
  /** What the learner will see (error message, broken behaviour). */
  symptom: LocalizedMedium,
  /** Why this happens in real jobs. */
  realWorldContext: LocalizedMedium,
});

/** 1 nudge, 2 direction, 3 near-solution (never the full answer). */
export const Hint = z.strictObject({
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  text: LocalizedMedium,
});

/** Tool guidance; L3 (learner's own cloud account) needs safety rules and a no-card path. */
export const ToolNotes = z.strictObject({
  freeAlternative: LocalizedMedium.optional(),
  paidEquivalent: LocalizedMedium.optional(),
  safetyRules: z.array(LocalizedMedium).max(10).optional(),
  noCardOption: LocalizedMedium.optional(),
  walkthroughUrl: z
    .url({ protocol: /^https$/ })
    .max(2_000)
    .optional(),
});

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
  toolNotes: ToolNotes.optional(),
  /** Links a no-AI test step to its individual assessment. */
  assessmentKey: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,79}$/, 'Use lowercase letters, digits and "-"')
    .optional(),

  // Teaching content carried over from the existing step template.
  /** Deliberate faults the learner must find and fix (0-2). */
  plantedProblems: z.array(PlantedProblem).max(2).default([]),
  /** Hint ladder, ordered by level, revealed one at a time after an attempt. */
  hints: z.array(Hint).max(5).default([]),
  /** Most hints a learner may use on this step. */
  maxHints: z.int().min(0).max(5).default(3),
  /** Explanation unlocked after the step is passed. */
  why: LocalizedText.optional(),
  /** Teacher-only strings that give the answer away. Never shown to learners or sent to AI. */
  solutionMarkers: z.array(z.string().trim().min(2).max(500)).max(50).default([]),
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
  }
  if ((kinds.has('ai_auto') || kinds.has('peers')) && !step.rubricId) {
    issue(['rubricId'], 'Peer and AI review score against a rubric: set rubricId');
  }
  const aiBlocked = aiModeBlock(step.aiMode, { type: step.type, aiAutoPass: kinds.has('ai_auto') });
  if (aiBlocked) issue(['aiMode'], AI_MODE_BLOCK_MESSAGES[aiBlocked]);
  if (step.type === 'no_ai_test') {
    // Locked decision: no-AI steps need a teacher's final approval.
    if (!kinds.has('teacher'))
      issue(
        ['passRule'],
        'No-AI tests need a teacher to approve (teacher or combined with teacher)',
      );
    if (step.timeLimitMinutes === undefined)
      issue(['timeLimitMinutes'], 'No-AI tests need a time limit');
  } else {
    if (step.timeLimitMinutes !== undefined)
      issue(['timeLimitMinutes'], 'Only no-AI tests have a time limit');
    if (step.assessmentKey !== undefined)
      issue(['assessmentKey'], 'Only no-AI tests link to an assessment');
  }
  step.hints.forEach((h, i) => {
    if (i > 0 && h.level < step.hints[i - 1].level)
      issue(['hints', i, 'level'], 'Hints must be ordered by level');
  });
  if (
    step.toolLevel === 'L3' &&
    step.toolNotes &&
    (!step.toolNotes.safetyRules?.length || !step.toolNotes.noCardOption)
  ) {
    issue(['toolNotes'], 'L3 steps need safety rules and a no-card option');
  }
}

export const StepDefinition = StepShape.superRefine(crossCheck);
export type StepDefinition = z.infer<typeof StepDefinition>;
/** Shape accepted as input (defaults not yet applied), e.g. what Studio sends. */
export type StepDefinitionInput = z.input<typeof StepDefinition>;
