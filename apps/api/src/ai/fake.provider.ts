import { AiError, AiJsonRequest, AiJsonResult, AiProvider } from './ai-provider';

type Responder = (req: AiJsonRequest) => unknown;

/**
 * Deterministic provider for tests and local development without an API key.
 * Tests can script responses (including bad or malicious ones) per purpose with `respondWith`.
 */
export class FakeAiProvider implements AiProvider {
  readonly name = 'fake';
  readonly calls: AiJsonRequest[] = [];
  private readonly responders = new Map<string, Responder>();

  respondWith(purpose: string, responder: Responder) {
    this.responders.set(purpose, responder);
  }

  reset() {
    this.responders.clear();
    this.calls.length = 0;
  }

  async generateJson(req: AiJsonRequest): Promise<AiJsonResult> {
    this.calls.push(req);
    const responder = this.responders.get(req.purpose) ?? DEFAULT_RESPONDERS[req.purpose];
    if (!responder)
      throw new AiError('unavailable', `Fake provider has no response for ${req.purpose}`);
    const json = responder(req);
    if (json instanceof AiError) throw json;
    return {
      json,
      model: 'fake-model',
      usage: { inputTokens: req.system.length + req.user.length, outputTokens: 100 },
    };
  }
}

/** A valid draft: `projectCount` projects x `stepsPerProject` steps, every step a quiz. */
export function fakeTrackDraft(projectCount: number, stepsPerProject: number) {
  const t = (en: string) => ({ en });
  return {
    projects: Array.from({ length: projectCount }, (_, p) => ({
      title: t(`Draft project ${p + 1}`),
      goal: t(`Real-world goal for project ${p + 1}`),
      steps: Array.from({ length: stepsPerProject }, (_, s) => ({
        title: t(`Draft step ${p + 1}.${s + 1}`),
        task: t('Do the thing on your own machine first.'),
        plantedProblems: [
          {
            title: t('A realistic mistake'),
            symptom: t('An error appears'),
            realWorldContext: t('This happens at work'),
          },
        ],
        hints: [
          { level: 1, text: t('Read the error message carefully.') },
          { level: 2, text: t('Look at the configuration file mentioned.') },
          { level: 3, text: t('Compare the setting with the documentation example.') },
        ],
        maxHints: 3,
        why: t('Because understanding the cause helps you fix it next time.'),
        toolLevel: 'L1',
        toolNotes: { freeAlternative: t('Use the free local tool.'), safetyRules: [] },
        checkType: 'quiz',
        checkConfig: {
          quiz: {
            questions: [
              { prompt: t('Which file did you change?'), options: [t('A'), t('B')], correct: [0] },
            ],
            passMark: 1,
          },
        },
        solutionMarkers: ['exact-fix-command'],
        estimatedMinutes: 20,
      })),
    })),
  };
}

const DEFAULT_RESPONDERS: Record<string, Responder> = {
  'authoring.track_draft': (req) =>
    fakeTrackDraft(Number(req.meta?.projectCount ?? 1), Number(req.meta?.stepsPerProject ?? 2)),
  'mentor.hint': () => ({
    hint: 'Look closely at the first line of the error and the file it names.',
  }),
  'mentor.chat': () => ({
    reply: 'Let us look at the error together. What does the first line say?',
  }),
  'dashboard.reteach': (req) => ({
    suggestion: `Likely misconception: reading the error top-down. Demo reading a stack trace for ${Number(req.meta?.learners ?? 0)} learners, then ask: which line is ours?`,
  }),
};
