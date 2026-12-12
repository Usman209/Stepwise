import {
  parseRubric,
  parseStep,
  type RubricInput,
  type StepDefinitionInput,
} from '@stepwise/schema';
import { deployProjects, deployTrack } from '../../prisma/seed-data/deploy-first-app';
import { convertLegacyStep, type ConvertOptions, type LegacyStep } from './legacy-step';

/*
 * Five real step configs from the seeded "Deploy your first app" track, one per legacy check
 * type, each converted BY HAND into the Phase 7 StepDefinition. The converter must produce
 * exactly these, and parseStep must accept them. If parseStep fails, fix the schema.
 */

const legacy = (title: string): LegacyStep => {
  const step = deployProjects.flatMap((p) => p.steps).find((s) => s.title.en === title);
  if (!step) throw new Error(`No seed step titled "${title}"`);
  return step;
};
const opts = (stepId: string, rubricId?: string): ConvertOptions => ({
  stepId,
  trackLevel: deployTrack.level,
  trackDefaultAiMode: deployTrack.defaultAiMode,
  rubricId,
});

const ID = {
  quiz: '01938a00-0000-7000-8000-0000000c0001',
  github: '01938a00-0000-7000-8000-0000000c0002',
  evidence: '01938a00-0000-7000-8000-0000000c0003',
  url: '01938a00-0000-7000-8000-0000000c0004',
  noAi: '01938a00-0000-7000-8000-0000000c0005',
  rubric: '01938a00-0000-7000-8000-0000000c0103',
};

// Long texts (task, why, problems, hints) carry over word for word; the hand conversion
// below spells out every structural decision and reuses the legacy text values.
const carried = (s: LegacyStep) => ({
  title: s.title,
  instructions: s.task,
  why: s.why,
  plantedProblems: s.plantedProblems ?? [],
  hints: s.hints ?? [],
  maxHints: s.maxHints ?? 3,
  toolLevel: s.toolLevel,
  estimatedMinutes: s.estimatedMinutes,
  solutionMarkers: s.solutionMarkers ?? [],
});

const shell = legacy('Find your way around the Linux shell');
const repo = legacy('Put the starter app on GitHub');
const runLocal = legacy('Run the app on your laptop');
const publicUrl = legacy('Put the app on a public URL');
const noAi = legacy('Fix a broken setup (no AI)');

const t = (en: string) => ({ en });

const hand: Record<
  string,
  { from: LegacyStep; o: ConvertOptions; definition: StepDefinitionInput; rubric?: RubricInput }
> = {
  'quiz → multiple choice, automatic': {
    from: shell,
    o: opts(ID.quiz),
    definition: {
      schemaVersion: 1,
      id: ID.quiz,
      type: 'graded',
      difficulty: 'beginner',
      aiMode: 'graded_hint',
      ...carried(shell),
      toolNotes: {
        freeAlternative: t(
          'WSL (Windows), the built-in Terminal (macOS/Linux) or Git Bash. All free.',
        ),
      },
      handIn: [
        {
          id: 'answers',
          type: 'multiple_choice',
          prompt: { en: 'Answer the questions.', ur: 'سوالات کے جواب دیں۔' },
          questions: [
            {
              id: 'q1',
              prompt: t('./deploy.sh says "Permission denied". What is the most likely cause?'),
              options: [
                { id: 'a', label: t('The file does not exist') },
                { id: 'b', label: t('The file is missing the execute permission') },
                { id: 'c', label: t('The disk is full') },
                { id: 'd', label: t('Bash is not installed') },
              ],
              multiSelect: false,
            },
            {
              id: 'q2',
              prompt: t('Which variable decides where the shell looks for commands like node?'),
              options: [
                { id: 'a', label: t('HOME') },
                { id: 'b', label: t('PATH') },
                { id: 'c', label: t('SHELL') },
                { id: 'd', label: t('USER') },
              ],
              multiSelect: false,
            },
            {
              id: 'q3',
              prompt: t('Which command shows the permissions of files in the current folder?'),
              options: [
                { id: 'a', label: t('ls -l') },
                { id: 'b', label: t('cd -p') },
                { id: 'c', label: t('pwd -l') },
                { id: 'd', label: t('cat -p') },
              ],
              multiSelect: false,
            },
          ],
        },
      ],
      checks: [
        {
          type: 'multiple_choice',
          handInId: 'answers',
          answers: [
            { questionId: 'q1', correct: ['b'] },
            { questionId: 'q2', correct: ['b'] },
            { questionId: 'q3', correct: ['a'] },
          ],
          passMark: 1,
        },
      ],
      passRule: { kind: 'automatic' },
    },
  },

  'github → github_repo, automatic, no fresh-push rule': {
    from: repo,
    o: opts(ID.github),
    definition: {
      schemaVersion: 1,
      id: ID.github,
      type: 'graded',
      difficulty: 'beginner',
      aiMode: 'graded_hint',
      ...carried(repo),
      toolNotes: {
        freeAlternative: t('Git (free) and a free GitHub account. Public repositories are free.'),
        safetyRules: [
          t('Never put real passwords or API keys in a repository, even a private one.'),
          t(
            'If a secret was ever pushed, treat it as leaked: rotate it, even after deleting the file.',
          ),
        ],
      },
      handIn: [
        {
          id: 'repo',
          type: 'github_repo',
          prompt: t('Link the GitHub repository you pushed your work to.'),
        },
      ],
      checks: [
        {
          type: 'github_repo',
          handInId: 'repo',
          rules: [
            { kind: 'repo_exists' },
            { kind: 'file_exists', path: 'server.js' },
            { kind: 'file_exists', path: '.gitignore' },
            { kind: 'file_absent', path: '.env' },
          ],
          requirePushAfterStepStart: false,
        },
      ],
      passRule: { kind: 'automatic' },
    },
  },

  'evidence (peer) → written + optional link, one peer approval, rubric': {
    from: runLocal,
    o: opts(ID.evidence, ID.rubric),
    definition: {
      schemaVersion: 1,
      id: ID.evidence,
      type: 'graded',
      difficulty: 'beginner',
      aiMode: 'graded_hint',
      ...carried(runLocal),
      toolNotes: { freeAlternative: t('Node.js LTS and curl, both free.') },
      handIn: [
        {
          id: 'evidence',
          type: 'short_written',
          prompt: t(
            'Paste the command you used to start the app and the output of curl http://localhost:<port>/health.',
          ),
          maxWords: 2000,
        },
        { id: 'link', type: 'link', prompt: t('Link to your work (optional).'), required: false },
      ],
      checks: [],
      passRule: { kind: 'peers', requiredApprovals: 1 },
      rubricId: ID.rubric,
    },
    rubric: {
      id: ID.rubric,
      title: t('Review: Run the app on your laptop'),
      criteria: [
        {
          id: 'c1',
          label: t('Criterion 1'),
          maxPoints: 1,
          guidance: t('The health response is JSON with "status":"ok"'),
        },
        {
          id: 'c2',
          label: t('Criterion 2'),
          maxPoints: 1,
          guidance: t('APP_NAME was provided through the environment, not by editing server.js'),
        },
      ],
    },
  },

  'url → link hand-in + link check, automatic, L3 tool notes': {
    from: publicUrl,
    o: opts(ID.url),
    definition: {
      schemaVersion: 1,
      id: ID.url,
      type: 'graded',
      difficulty: 'beginner',
      aiMode: 'graded_hint',
      ...carried(publicUrl),
      toolNotes: {
        freeAlternative: publicUrl.toolNotes!.freeAlternative,
        paidEquivalent: publicUrl.toolNotes!.paidEquivalent,
        safetyRules: publicUrl.toolNotes!.safetyRules,
        noCardOption: publicUrl.toolNotes!.noCardOption,
      },
      handIn: [
        {
          id: 'url',
          type: 'link',
          prompt: t('Paste the public URL of your running app.'),
          pathHint: '/health',
        },
      ],
      checks: [{ type: 'link', handInId: 'url', expectStatus: 200, bodyContains: '"status":"ok"' }],
      passRule: { kind: 'automatic' },
    },
  },

  'no_ai_test → timed, AI off, teacher decides, linked assessment': {
    from: noAi,
    o: opts(ID.noAi),
    definition: {
      schemaVersion: 1,
      id: ID.noAi,
      type: 'no_ai_test',
      difficulty: 'beginner',
      aiMode: 'disabled',
      timeLimitMinutes: 45,
      assessmentKey: 'deploy-fix-broken-setup',
      ...carried(noAi),
      maxHints: 0,
      toolNotes: { freeAlternative: t('Same free tools as the rest of the track.') },
      handIn: [
        {
          id: 'report',
          type: 'short_written',
          prompt: t('Describe each fault you found and how you fixed it.'),
          maxWords: 2000,
        },
        {
          id: 'fixes',
          type: 'link',
          prompt: t('Link to the repository or commit with your fixes (optional).'),
          required: false,
        },
      ],
      checks: [],
      passRule: { kind: 'teacher', requireChecksFirst: false },
    },
  },
};

describe('convertLegacyStep: hand-converted seed fixtures', () => {
  it.each(Object.entries(hand))('%s', (_name, { from, o, definition, rubric }) => {
    const converted = convertLegacyStep(from, o);
    expect(converted.definition).toEqual(definition);
    expect(converted.rubric).toEqual(rubric);

    // The hand conversion parses, and parsing is stable (parse(parse(x)) === parse(x)).
    const parsed = parseStep(definition);
    expect(parseStep(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    if (rubric) expect(parseRubric(rubric).criteria).toHaveLength(rubric.criteria.length);
  });

  it('keeps the legacy single-choice answer key and pass mark', () => {
    const parsed = parseStep(convertLegacyStep(shell, opts(ID.quiz)).definition);
    expect(parsed.checks[0]).toMatchObject({ type: 'multiple_choice', passMark: 1 });
  });
});

describe('convertLegacyStep: every seed step', () => {
  const all = deployProjects.flatMap((p) => p.steps);

  it('covers all five legacy check types', () => {
    expect(new Set(all.map((s) => s.checkType))).toEqual(
      new Set(['quiz', 'github', 'evidence', 'url', 'no_ai_test']),
    );
  });

  it.each(all.map((s, i) => [s.title.en, s, i] as const))('%s converts and parses', (_t, s, i) => {
    const stepId = `01938a00-0000-7000-8000-${String(i + 1).padStart(12, '0')}`;
    const rubricId = s.checkType === 'evidence' ? ID.rubric : undefined;
    const { definition, rubric } = convertLegacyStep(s, opts(stepId, rubricId));
    expect(() => parseStep(definition)).not.toThrow();
    if (rubric) expect(() => parseRubric(rubric)).not.toThrow();
  });
});

describe('convertLegacyStep: mapping rules', () => {
  const base = legacy('Put the starter app on GitHub');

  it.each([
    ['full_ai', 'practice', 'practice_full'],
    ['hints_only', 'graded', 'graded_hint'],
    ['no_ai', 'graded', 'disabled'],
  ] as const)('step aiMode %s → type %s, aiMode %s', (legacyMode, type, aiMode) => {
    const { definition } = convertLegacyStep({ ...base, aiMode: legacyMode }, opts(ID.github));
    expect(definition).toMatchObject({ type, aiMode });
    expect(() => parseStep(definition)).not.toThrow();
  });

  it('falls back to the track default AI mode when the step has none', () => {
    const { definition } = convertLegacyStep(
      { ...base, aiMode: undefined },
      { ...opts(ID.github), trackDefaultAiMode: 'full_ai' },
    );
    expect(definition.aiMode).toBe('practice_full');
  });

  it('turns a multi-answer quiz question into multi-select', () => {
    const quiz = {
      ...shell,
      checkConfig: {
        questions: [{ prompt: t('Pick two'), options: [t('x'), t('y'), t('z')], correct: [0, 2] }],
        passMark: 1,
      },
    };
    const parsed = parseStep(convertLegacyStep(quiz, opts(ID.quiz)).definition);
    expect(parsed.handIn[0]).toMatchObject({ questions: [{ multiSelect: true }] });
    expect(parsed.checks[0]).toMatchObject({ answers: [{ correct: ['a', 'c'] }] });
  });

  it('teacher-reviewed evidence with files gets an optional upload and a teacher rule', () => {
    const ev = {
      ...runLocal,
      checkConfig: { ...runLocal.checkConfig, reviewer: 'teacher', acceptsFile: true },
    };
    const parsed = parseStep(convertLegacyStep(ev, opts(ID.evidence, ID.rubric)).definition);
    expect(parsed.passRule).toEqual({ kind: 'teacher', requireChecksFirst: false });
    expect(parsed.handIn.map((h) => [h.id, h.type, h.required])).toEqual([
      ['evidence', 'short_written', true],
      ['link', 'link', false],
      ['file', 'file_upload', false],
    ]);
  });

  it('refuses an evidence step without a rubric id', () => {
    expect(() => convertLegacyStep(runLocal, opts(ID.evidence))).toThrow(/rubricId/);
  });
});
