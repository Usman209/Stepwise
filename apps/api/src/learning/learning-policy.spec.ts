import {
  isSubstantialAttempt,
  canAttempt,
  canChat,
  canRequestHint,
  canStartCheck,
  effectiveAiMode,
  hintLimit,
  revealsWhy,
  stateAfterAttempt,
  stateAfterCheck,
} from './learning-policy';

describe('LearningPolicy', () => {
  describe('effectiveAiMode', () => {
    it('prefers cohort override, then step, then track default', () => {
      expect(effectiveAiMode('quiz', null, 'hints_only')).toBe('hints_only');
      expect(effectiveAiMode('quiz', 'full_ai', 'hints_only')).toBe('full_ai');
      expect(effectiveAiMode('quiz', 'full_ai', 'hints_only', 'no_ai')).toBe('no_ai');
    });
    it('forces no_ai for no-AI tests, even with an override', () => {
      expect(effectiveAiMode('no_ai_test', 'full_ai', 'full_ai', 'full_ai')).toBe('no_ai');
    });
  });

  it('hintLimit is the authored ladder capped by maxHints; zero for no-AI tests', () => {
    expect(hintLimit('quiz', 3, 2)).toBe(2);
    expect(hintLimit('quiz', 1, 3)).toBe(1);
    expect(hintLimit('no_ai_test', 3, 3)).toBe(0);
  });

  describe('attempts', () => {
    it('are blocked on locked and passed steps', () => {
      expect(canAttempt('locked')).toEqual({ ok: false, code: 'STEP_LOCKED' });
      expect(canAttempt('passed')).toEqual({ ok: false, code: 'STEP_ALREADY_PASSED' });
      expect(canAttempt('checking').ok).toBe(true);
    });
    it('move available → attempted and leave other states alone', () => {
      expect(stateAfterAttempt('available')).toBe('attempted');
      expect(stateAfterAttempt('checking')).toBe('checking');
    });
  });

  describe('hints', () => {
    const base = {
      state: 'attempted' as const,
      mode: 'hints_only' as const,
      attemptCount: 1,
      hintsUsed: 0,
      limit: 3,
    };
    it('require a prior attempt (try first)', () => {
      expect(canRequestHint({ ...base, state: 'available', attemptCount: 0 })).toEqual({
        ok: false,
        code: 'HINTS_LOCKED_TRY_FIRST',
      });
    });
    it('stop at the limit', () => {
      expect(canRequestHint({ ...base, hintsUsed: 3 })).toEqual({
        ok: false,
        code: 'HINT_LIMIT_REACHED',
      });
    });
    it('are refused in no_ai mode, including authored hints', () => {
      expect(canRequestHint({ ...base, mode: 'no_ai' })).toEqual({
        ok: false,
        code: 'AI_DISABLED',
      });
    });
    it('climb the ladder one level at a time', () => {
      expect(canRequestHint({ ...base, hintsUsed: 1 })).toEqual({ ok: true, next: 2 });
    });
    it('are refused on locked steps before anything else', () => {
      expect(canRequestHint({ ...base, state: 'locked', mode: 'no_ai' })).toEqual({
        ok: false,
        code: 'STEP_LOCKED',
      });
    });
  });

  it('chat needs full_ai and an attempt', () => {
    expect(canChat('attempted', 'hints_only', 1)).toEqual({
      ok: false,
      code: 'AI_MODE_NOT_ALLOWED',
    });
    expect(canChat('available', 'full_ai', 0)).toEqual({
      ok: false,
      code: 'HINTS_LOCKED_TRY_FIRST',
    });
    expect(canChat('attempted', 'full_ai', 1).ok).toBe(true);
  });

  describe('checks', () => {
    it('require an attempt first', () => {
      expect(canStartCheck('available', 0, 'quiz', 'check')).toEqual({
        ok: false,
        code: 'ATTEMPT_REQUIRED',
      });
    });
    it('allow one at a time', () => {
      expect(canStartCheck('checking', 2, 'url', 'check')).toEqual({
        ok: false,
        code: 'CHECK_IN_PROGRESS',
      });
    });
    it('route automated types to /check and reviewed types to /submissions', () => {
      expect(canStartCheck('attempted', 1, 'evidence', 'check').ok).toBe(false);
      expect(canStartCheck('attempted', 1, 'evidence', 'submission').ok).toBe(true);
      expect(canStartCheck('attempted', 1, 'no_ai_test', 'submission').ok).toBe(true);
      expect(canStartCheck('attempted', 1, 'github', 'submission').ok).toBe(false);
    });
    it('count failures but not infrastructure errors', () => {
      expect(stateAfterCheck('passed')).toEqual({ state: 'passed', failedCheck: false });
      expect(stateAfterCheck('failed')).toEqual({ state: 'attempted', failedCheck: true });
      expect(stateAfterCheck('error')).toEqual({ state: 'attempted', failedCheck: false });
    });
  });

  it('reveals "why" only after passing', () => {
    expect(revealsWhy('checking')).toBe(false);
    expect(revealsWhy('passed')).toBe(true);
  });
});

describe('isSubstantialAttempt', () => {
  it('needs a real sentence or pasted output', () => {
    expect(isSubstantialAttempt('idk')).toBe(false);
    expect(isSubstantialAttempt('  short one  ', '   ')).toBe(false);
    expect(isSubstantialAttempt('I ran docker run and port 80 was busy')).toBe(true);
    expect(isSubstantialAttempt('ran it', 'Error: EADDRINUSE :::80')).toBe(true);
  });
});
