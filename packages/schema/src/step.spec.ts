import { advancedStep, beginnerStep, intermediateStep, tieredSteps } from './fixtures/steps';
import { parseStep } from './parse';
import { SchemaValidationError, StepValidationError } from './errors';
import type { StepDefinitionInput } from './step';

type Mutable = Record<string, any>;
const edit = (step: StepDefinitionInput, change: (s: Mutable) => void): unknown => {
  const copy = structuredClone(step) as Mutable;
  change(copy);
  return copy;
};

/** Parses and returns the issue paths (fails the test if it parses). */
function issuePaths(input: unknown): string[] {
  try {
    parseStep(input);
  } catch (e) {
    expect(e).toBeInstanceOf(StepValidationError);
    return (e as StepValidationError).issues.map((i) => i.path);
  }
  throw new Error('expected parseStep to throw');
}

describe('parseStep: realistic steps, one per difficulty tier', () => {
  it.each(Object.entries(tieredSteps))('%s step parses', (tier, step) => {
    const parsed = parseStep(step);
    expect(parsed.difficulty).toBe(tier);
    expect(parsed.schemaVersion).toBe(1);
  });

  it('applies defaults', () => {
    const parsed = parseStep(intermediateStep);
    const repo = parsed.handIn.find((h) => h.id === 'repo');
    expect(repo).toMatchObject({ required: true, branch: 'main', visibility: 'public' });
    const link = parsed.checks.find((c) => c.type === 'link');
    expect(link).toMatchObject({ expectStatus: 200 });
    const gh = parsed.checks.find((c) => c.type === 'github_repo');
    expect(gh).toMatchObject({ requirePushAfterStepStart: true });
    expect(parsed.passRule).toEqual({
      kind: 'combined',
      all: [
        { kind: 'automatic' },
        { kind: 'peers', requiredApprovals: 2, teacherFallbackHours: 72 },
      ],
    });
  });

  it('is idempotent: parsing parsed output gives the same value', () => {
    for (const step of Object.values(tieredSteps)) {
      const once = parseStep(step);
      expect(parseStep(JSON.parse(JSON.stringify(once)))).toEqual(once);
    }
  });
});

describe('parseStep: invalid configs reject with the field path', () => {
  it('throws a typed error whose message names the path', () => {
    const bad = edit(beginnerStep, (s) => (s.title.en = '  '));
    expect(() => parseStep(bad)).toThrow(StepValidationError);
    expect(() => parseStep(bad)).toThrow(SchemaValidationError);
    expect(() => parseStep(bad)).toThrow(/Invalid step: title\.en:/);
  });

  it.each<[string, StepDefinitionInput, (s: Mutable) => void, string]>([
    ['empty title', beginnerStep, (s) => (s.title.en = ''), 'title.en'],
    ['unknown hand-in type', beginnerStep, (s) => (s.handIn[0].type = 'video'), 'handIn.0.type'],
    ['unknown field (no silent extras)', beginnerStep, (s) => (s.handIn[0].secret = 1), 'handIn.0'],
    [
      'answer key inside the learner-visible hand-in',
      beginnerStep,
      (s) => (s.handIn[1].questions[0].correct = ['b']),
      'handIn.1.questions.0',
    ],
    ['duplicate hand-in id', beginnerStep, (s) => (s.handIn[1].id = 'output'), 'handIn.1.id'],
    [
      'duplicate option id',
      beginnerStep,
      (s) => (s.handIn[1].questions[0].options[2].id = 'a'),
      'handIn.1.questions.0.options.2.id',
    ],
    [
      'check targets a missing hand-in',
      beginnerStep,
      (s) => (s.checks[0].handInId = 'nope'),
      'checks.0.handInId',
    ],
    [
      'check type differs from hand-in',
      intermediateStep,
      (s) => (s.checks[1].handInId = 'repo'),
      'checks.1.type',
    ],
    [
      'answer names a missing option',
      beginnerStep,
      (s) => (s.checks[1].answers[0].correct = ['z']),
      'checks.1.answers.0.correct.0',
    ],
    [
      'single-choice with two answers',
      beginnerStep,
      (s) => (s.checks[1].answers[0].correct = ['a', 'b']),
      'checks.1.answers.0.correct',
    ],
    [
      'question without an answer key',
      beginnerStep,
      (s) => s.checks[1].answers.pop(),
      'checks.1.answers',
    ],
    ['pass mark above 1', beginnerStep, (s) => (s.checks[1].passMark = 1.5), 'checks.1.passMark'],
    [
      'github rule without a path',
      intermediateStep,
      (s) => delete s.checks[0].rules[0].path,
      'checks.0.rules.0.path',
    ],
    [
      'bad workflow file',
      intermediateStep,
      (s) => (s.checks[0].rules[2].workflowFile = 'ci.yml'),
      'checks.0.rules.2.workflowFile',
    ],
    [
      'private repos not yet allowed',
      intermediateStep,
      (s) => (s.handIn[0].visibility = 'private'),
      'handIn.0.visibility',
    ],
    [
      'three peer approvals',
      intermediateStep,
      (s) => (s.passRule.all[1].requiredApprovals = 3),
      'passRule.all.1.requiredApprovals',
    ],
    ['peers without a rubric', intermediateStep, (s) => delete s.rubricId, 'rubricId'],
    [
      'AI auto-pass on a graded step',
      intermediateStep,
      (s) => (s.passRule = { kind: 'ai_auto' }),
      'passRule.kind',
    ],
    [
      'full AI help on a graded step',
      intermediateStep,
      (s) => (s.aiMode = 'practice_full'),
      'aiMode',
    ],
    ['AI allowed in a no-AI test', advancedStep, (s) => (s.aiMode = 'graded_hint'), 'aiMode'],
    [
      'no-AI test without a teacher',
      advancedStep,
      (s) => (s.passRule = { kind: 'automatic' }),
      'passRule',
    ],
    [
      'no-AI test without a time limit',
      advancedStep,
      (s) => delete s.timeLimitMinutes,
      'timeLimitMinutes',
    ],
    [
      'required file kind the hand-in refuses',
      advancedStep,
      (s) => (s.checks[1].requireKinds = ['pdf']),
      'checks.1.requireKinds.0',
    ],
    [
      'upload larger than the cap',
      advancedStep,
      (s) => (s.handIn[1].maxSizeBytes = 50 * 1024 * 1024),
      'handIn.1.maxSizeBytes',
    ],
    [
      'automatic rule leaves a required hand-in unreviewed',
      beginnerStep,
      (s) => s.checks.pop(),
      'handIn.1',
    ],
    [
      'same rule twice in combined',
      advancedStep,
      (s) => s.passRule.all.push({ kind: 'teacher' }),
      'passRule.all.2.kind',
    ],
    ['hints out of level order', beginnerStep, (s) => s.hints.reverse(), 'hints.1.level'],
    ['hint level 4', beginnerStep, (s) => (s.hints[0].level = 4), 'hints.0.level'],
    ['maxHints above 5', beginnerStep, (s) => (s.maxHints = 6), 'maxHints'],
    [
      'planted problem as plain text',
      intermediateStep,
      (s) => (s.plantedProblems[0] = { en: 'x' }),
      'plantedProblems.0',
    ],
    [
      'assessment key outside a no-AI test',
      beginnerStep,
      (s) => (s.assessmentKey = 'some-test'),
      'assessmentKey',
    ],
    ['bad assessment key', advancedStep, (s) => (s.assessmentKey = 'Bad Key'), 'assessmentKey'],
    [
      'L3 tool notes without a no-card option',
      intermediateStep,
      (s) => {
        s.toolLevel = 'L3';
        delete s.toolNotes.noCardOption;
      },
      'toolNotes',
    ],
    [
      'walkthrough over plain http',
      intermediateStep,
      (s) => (s.toolNotes.walkthroughUrl = 'http://example.com/video'),
      'toolNotes.walkthroughUrl',
    ],
    [
      'one-character solution marker',
      advancedStep,
      (s) => (s.solutionMarkers = ['x']),
      'solutionMarkers.0',
    ],
  ])('%s → %s', (_name, step, change, path) => {
    expect(issuePaths(edit(step, change))).toContain(path);
  });

  it('allows AI auto-pass only on a practice step with full AI and a rubric', () => {
    const ok = edit(beginnerStep, (s) => {
      s.passRule = { kind: 'combined', all: [{ kind: 'automatic' }, { kind: 'ai_auto' }] };
      s.rubricId = '01938a00-0000-7000-8000-0000000a0001';
    });
    expect(parseStep(ok).passRule).toMatchObject({
      all: [{}, { kind: 'ai_auto', minConfidence: 0.75 }],
    });
    const noRubric = edit(
      beginnerStep,
      (s) => (s.passRule = { kind: 'combined', all: [{ kind: 'automatic' }, { kind: 'ai_auto' }] }),
    );
    expect(issuePaths(noRubric)).toEqual(['rubricId']);
  });

  it('rejects non-objects at the root', () => {
    expect(issuePaths(null)).toEqual(['']);
    expect(issuePaths('step')).toEqual(['']);
  });
});
