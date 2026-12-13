import type { RubricInput, StepDefinitionInput } from '@stepwise/schema';
import { SCHEMA_VERSION } from '@stepwise/schema';
import type { LText } from '../common/i18n/ltext';
import type { CreateStepDto } from './dto/content.dto';
import type {
  EvidenceConfigDto,
  GithubConfigDto,
  NoAiTestConfigDto,
  QuizConfigDto,
  UrlConfigDto,
} from '../checks/check-configs';

/*
 * Converts a legacy step (Phase 1-6 shape: one checkType + raw checkConfig JSON) into a
 * Phase 7 StepDefinition. Used by the seed and, later, by the migration of existing tracks.
 * The output must pass parseStep; if it does not, the schema is wrong, not the converter.
 */

export type LegacyStep = Pick<
  CreateStepDto,
  | 'title'
  | 'task'
  | 'plantedProblems'
  | 'hints'
  | 'maxHints'
  | 'why'
  | 'toolLevel'
  | 'toolNotes'
  | 'aiMode'
  | 'checkType'
  | 'checkConfig'
  | 'solutionMarkers'
  | 'estimatedMinutes'
>;

export interface ConvertOptions {
  /** The step's id (the new definition keeps the legacy step id). */
  stepId: string;
  trackLevel: 'beginner' | 'intermediate' | 'advanced';
  trackDefaultAiMode: 'no_ai' | 'hints_only' | 'full_ai';
  /** Required for evidence steps: id of the rubric built from the legacy rubric lines. */
  rubricId?: string;
}

export interface ConvertedStep {
  definition: StepDefinitionInput;
  /** Present when the legacy step had a review rubric (evidence steps). */
  rubric?: RubricInput;
}

const AI_MODE = {
  full_ai: 'practice_full',
  hints_only: 'graded_hint',
  no_ai: 'disabled',
} as const;

const lt = (t: LText) => (t.ur ? { en: t.en, ur: t.ur } : { en: t.en });
const omitUndefined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const PROMPTS = {
  quiz: { en: 'Answer the questions.', ur: 'سوالات کے جواب دیں۔' },
  url: { en: 'Paste the public URL of your running app.' },
  github: { en: 'Link the GitHub repository you pushed your work to.' },
  noAiWritten: { en: 'Describe each fault you found and how you fixed it.' },
  noAiLink: { en: 'Link to the repository or commit with your fixes (optional).' },
  evidenceLink: { en: 'Link to your work (optional).' },
  evidenceFile: { en: 'Attach a screenshot or file (optional).' },
};

interface CheckParts {
  handIn: StepDefinitionInput['handIn'];
  checks: StepDefinitionInput['checks'];
  passRule: StepDefinitionInput['passRule'];
  rubric?: RubricInput;
}

function quiz(c: QuizConfigDto): CheckParts {
  const optionId = (i: number) => String.fromCharCode(97 + i); // a, b, c...
  return {
    handIn: [
      {
        id: 'answers',
        type: 'multiple_choice',
        prompt: PROMPTS.quiz,
        questions: c.questions.map((q, qi) => ({
          id: `q${qi + 1}`,
          prompt: lt(q.prompt),
          options: q.options.map((o, oi) => ({ id: optionId(oi), label: lt(o) })),
          multiSelect: q.correct.length > 1,
        })),
      },
    ],
    checks: [
      {
        type: 'multiple_choice',
        handInId: 'answers',
        answers: c.questions.map((q, qi) =>
          omitUndefined({
            questionId: `q${qi + 1}`,
            correct: q.correct.map(optionId),
            explanation: q.explanation && lt(q.explanation),
          }),
        ),
        passMark: c.passMark,
      },
    ],
    passRule: { kind: 'automatic' },
  };
}

function github(c: GithubConfigDto): CheckParts {
  return {
    handIn: [{ id: 'repo', type: 'github_repo', prompt: PROMPTS.github }],
    checks: [
      {
        type: 'github_repo',
        handInId: 'repo',
        rules: c.rules.map((r) =>
          r.kind === 'repo_exists'
            ? { kind: 'repo_exists' as const }
            : r.kind === 'workflow_passed'
              ? { kind: 'workflow_passed' as const, workflowFile: r.workflowFile! }
              : { kind: r.kind, path: r.path! },
        ),
        // Legacy checks never required a fresh push; keep that behaviour for migrated steps.
        requirePushAfterStepStart: false,
      },
    ],
    passRule: { kind: 'automatic' },
  };
}

function url(c: UrlConfigDto): CheckParts {
  return {
    handIn: [
      omitUndefined({
        id: 'url',
        type: 'link' as const,
        prompt: PROMPTS.url,
        pathHint: c.pathHint,
      }),
    ],
    checks: [
      omitUndefined({
        type: 'link' as const,
        handInId: 'url',
        expectStatus: c.expectStatus,
        bodyContains: c.expectBodyContains,
      }),
    ],
    passRule: { kind: 'automatic' },
  };
}

function evidence(c: EvidenceConfigDto, title: LText, rubricId?: string): CheckParts {
  if (!rubricId) throw new Error('An evidence step needs a rubricId for its review rubric');
  const handIn: StepDefinitionInput['handIn'] = [
    { id: 'evidence', type: 'short_written', prompt: lt(c.prompt), maxWords: 2_000 },
    { id: 'link', type: 'link', prompt: PROMPTS.evidenceLink, required: false },
  ];
  if (c.acceptsFile) {
    handIn.push({
      id: 'file',
      type: 'file_upload',
      prompt: PROMPTS.evidenceFile,
      required: false,
      accept: ['png', 'jpeg', 'pdf', 'txt'],
    });
  }
  return {
    handIn,
    checks: [],
    // Legacy reviews: one approval (teacher or a peer) decides.
    passRule:
      c.reviewer === 'peer'
        ? { kind: 'peers', requiredApprovals: 1 }
        : { kind: 'teacher', requireChecksFirst: false },
    rubric: {
      id: rubricId,
      title: { en: `Review: ${title.en}`.slice(0, 200) },
      criteria: c.rubric.map((text, i) => ({
        id: `c${i + 1}`,
        label: { en: `Criterion ${i + 1}` },
        maxPoints: 1,
        guidance: lt(text),
      })),
    },
  };
}

function noAiTest(): CheckParts {
  return {
    handIn: [
      { id: 'report', type: 'short_written', prompt: PROMPTS.noAiWritten, maxWords: 2_000 },
      { id: 'fixes', type: 'link', prompt: PROMPTS.noAiLink, required: false },
    ],
    checks: [],
    passRule: { kind: 'teacher', requireChecksFirst: false },
  };
}

export function convertLegacyStep(legacy: LegacyStep, opts: ConvertOptions): ConvertedStep {
  const cfg = legacy.checkConfig as unknown;
  const parts: CheckParts =
    legacy.checkType === 'quiz'
      ? quiz(cfg as QuizConfigDto)
      : legacy.checkType === 'github'
        ? github(cfg as GithubConfigDto)
        : legacy.checkType === 'url'
          ? url(cfg as UrlConfigDto)
          : legacy.checkType === 'evidence'
            ? evidence(cfg as EvidenceConfigDto, legacy.title, opts.rubricId)
            : noAiTest();

  const isNoAiTest = legacy.checkType === 'no_ai_test';
  const legacyAi = legacy.aiMode ?? opts.trackDefaultAiMode;
  const aiMode = isNoAiTest ? 'disabled' : AI_MODE[legacyAi];
  const type = isNoAiTest ? 'no_ai_test' : aiMode === 'practice_full' ? 'practice' : 'graded';
  const noAi = isNoAiTest ? (cfg as NoAiTestConfigDto) : undefined;

  const definition: StepDefinitionInput = omitUndefined({
    schemaVersion: SCHEMA_VERSION,
    id: opts.stepId,
    type,
    difficulty: opts.trackLevel,
    title: lt(legacy.title),
    instructions: lt(legacy.task),
    handIn: parts.handIn,
    checks: parts.checks,
    passRule: parts.passRule,
    rubricId: parts.rubric ? opts.rubricId : undefined,
    aiMode,
    timeLimitMinutes: noAi?.timeLimitMinutes,
    assessmentKey: noAi?.assessmentKey,
    estimatedMinutes: legacy.estimatedMinutes,
    toolLevel: legacy.toolLevel,
    toolNotes: legacy.toolNotes && convertToolNotes(legacy.toolNotes),
    plantedProblems: (legacy.plantedProblems ?? []).map((p) => ({
      title: lt(p.title),
      symptom: lt(p.symptom),
      realWorldContext: lt(p.realWorldContext),
    })),
    hints: (legacy.hints ?? []).map((h) => ({ level: h.level, text: lt(h.text) })),
    maxHints: legacy.maxHints ?? 3,
    why: lt(legacy.why),
    solutionMarkers: legacy.solutionMarkers ?? [],
  });
  return omitUndefined({ definition, rubric: parts.rubric });
}

function convertToolNotes(n: NonNullable<LegacyStep['toolNotes']>) {
  return omitUndefined({
    freeAlternative: n.freeAlternative && lt(n.freeAlternative),
    paidEquivalent: n.paidEquivalent && lt(n.paidEquivalent),
    safetyRules: n.safetyRules?.map(lt),
    noCardOption: n.noCardOption && lt(n.noCardOption),
    walkthroughUrl: n.walkthroughUrl,
  });
}
