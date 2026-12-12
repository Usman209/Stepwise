import { validateCheckConfig } from './check-configs';

const t = (en: string) => ({ en });

describe('validateCheckConfig', () => {
  it('accepts a valid config for each type', () => {
    expect(
      validateCheckConfig('quiz', {
        questions: [{ prompt: t('Q'), options: [t('a'), t('b')], correct: [1] }],
        passMark: 0.5,
      }).ok,
    ).toBe(true);
    expect(validateCheckConfig('url', { expectStatus: 200, pathHint: '/health' }).ok).toBe(true);
    expect(
      validateCheckConfig('github', { rules: [{ kind: 'file_exists', path: 'Dockerfile' }] }).ok,
    ).toBe(true);
    expect(
      validateCheckConfig('evidence', {
        reviewer: 'peer',
        prompt: t('Paste'),
        rubric: [t('ok')],
        acceptsFile: false,
      }).ok,
    ).toBe(true);
    expect(
      validateCheckConfig('no_ai_test', { assessmentKey: 'fix-it', timeLimitMinutes: 30 }).ok,
    ).toBe(true);
  });

  it('rejects quiz answers that point at missing options', () => {
    const res = validateCheckConfig('quiz', {
      questions: [{ prompt: t('Q'), options: [t('a'), t('b')], correct: [3] }],
      passMark: 1,
    });
    expect(res).toMatchObject({
      ok: false,
      issues: [{ path: 'questions.0.correct', issues: ['indexOutOfRange'] }],
    });
  });

  it('requires the fields each GitHub rule needs', () => {
    expect(validateCheckConfig('github', { rules: [{ kind: 'file_exists' }] }).ok).toBe(false);
    expect(
      validateCheckConfig('github', {
        rules: [{ kind: 'workflow_passed', workflowFile: 'ci.yml' }],
      }).ok,
    ).toBe(false);
    expect(
      validateCheckConfig('github', {
        rules: [{ kind: 'workflow_passed', workflowFile: '.github/workflows/ci.yml' }],
      }).ok,
    ).toBe(true);
  });

  it('rejects path traversal in GitHub paths', () => {
    expect(
      validateCheckConfig('github', { rules: [{ kind: 'file_exists', path: '/etc/passwd' }] }).ok,
    ).toBe(false);
  });

  it('rejects unknown fields and non-objects', () => {
    expect(validateCheckConfig('url', { expectStatus: 200, followRedirects: 99 }).ok).toBe(false);
    expect(validateCheckConfig('url', 'http://x').ok).toBe(false);
    expect(validateCheckConfig('url', []).ok).toBe(false);
  });

  it('returns a plain JSON object (safe to store in JSONB)', () => {
    const res = validateCheckConfig('url', { expectStatus: 200 });
    expect(res.ok && Object.getPrototypeOf(res.value)).toBe(Object.prototype);
  });
});
