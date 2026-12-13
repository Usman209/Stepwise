import { beginnerStep } from './fixtures/steps';
import { parseStep } from './parse';
import { StepValidationError } from './errors';
import { BankQuestion } from './question-bank';

type Mutable = Record<string, any>;
const POOL = '01938a00-0000-7000-8000-0000000b0001';

/** The beginner step's quiz, changed by `change` (index 1 is the quiz hand-in, check 1 its key). */
function quiz(change: (handIn: Mutable, check: Mutable) => void): unknown {
  const s = structuredClone(beginnerStep) as Mutable;
  change(s.handIn[1], s.checks[1]);
  return s;
}
function issuePaths(input: unknown): string[] {
  try {
    parseStep(input);
  } catch (e) {
    expect(e).toBeInstanceOf(StepValidationError);
    return (e as StepValidationError).issues.map((i) => i.path);
  }
  throw new Error('expected parseStep to throw');
}

describe('quiz settings', () => {
  it('defaults: one attempt, options in authored order, no bank', () => {
    const q = parseStep(beginnerStep).handIn[1];
    expect(q).toMatchObject({ attemptsAllowed: 1, shuffleOptions: false });
    expect(q).not.toHaveProperty('fromBank');
  });

  it('accepts attempts, shuffle and a bank draw next to fixed questions', () => {
    const q = parseStep(
      quiz((h) =>
        Object.assign(h, {
          attemptsAllowed: 3,
          shuffleOptions: true,
          fromBank: { poolId: POOL, count: 5 },
        }),
      ),
    ).handIn[1];
    expect(q).toMatchObject({
      attemptsAllowed: 3,
      shuffleOptions: true,
      fromBank: { poolId: POOL, count: 5 },
    });
  });

  it('a quiz may come only from the bank: no fixed questions, empty answer key', () => {
    const parsed = parseStep(
      quiz((h, c) => {
        h.questions = [];
        h.fromBank = { poolId: POOL, count: 10 };
        c.answers = [];
      }),
    );
    expect(parsed.handIn[1]).toMatchObject({ questions: [], fromBank: { count: 10 } });
  });

  it.each([
    [
      'no questions at all',
      (h: Mutable, c: Mutable) => ((h.questions = []), (c.answers = [])),
      'handIn.1.questions',
    ],
    [
      'more than 20 questions in total',
      (h: Mutable) => (h.fromBank = { poolId: POOL, count: 19 }),
      'handIn.1.fromBank.count',
    ],
    ['attempts out of range', (h: Mutable) => (h.attemptsAllowed = 0), 'handIn.1.attemptsAllowed'],
    [
      'pool id is not a uuid',
      (h: Mutable) => (h.fromBank = { poolId: 'algebra', count: 2 }),
      'handIn.1.fromBank.poolId',
    ],
    [
      'draw of zero',
      (h: Mutable) => (h.fromBank = { poolId: POOL, count: 0 }),
      'handIn.1.fromBank.count',
    ],
  ])('rejects %s', (_name, change, path) => {
    expect(issuePaths(quiz(change))).toContain(path);
  });

  it('still requires an answer key for every fixed question', () => {
    expect(issuePaths(quiz((_h, c) => (c.answers = [])))).toContain('checks.1.answers');
  });

  it('never puts answers in the learner-visible hand-in', () => {
    expect(
      issuePaths(quiz((h) => (h.fromBank = { poolId: POOL, count: 1, correct: ['a'] }))),
    ).toContain('handIn.1.fromBank');
  });
});

describe('BankQuestion', () => {
  const ok = {
    prompt: { en: 'Which command lists running containers?' },
    options: [
      { id: 'a', label: { en: 'docker ps' } },
      { id: 'b', label: { en: 'docker images' } },
    ],
    correct: ['a'],
    explanation: { en: '`ps` lists containers; `images` lists images.' },
  };
  const paths = (v: unknown) => {
    const r = BankQuestion.safeParse(v);
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
  };

  it('parses with defaults', () => {
    expect(BankQuestion.parse(ok)).toEqual({ ...ok, multiSelect: false });
  });
  it('multi-select may have several correct options', () => {
    expect(paths({ ...ok, multiSelect: true, correct: ['a', 'b'] })).toEqual([]);
  });
  it.each([
    ['single-choice with two correct', { ...ok, correct: ['a', 'b'] }, 'correct'],
    ['correct option that does not exist', { ...ok, correct: ['z'] }, 'correct.0'],
    ['duplicate correct option', { ...ok, multiSelect: true, correct: ['a', 'a'] }, 'correct.1'],
    ['duplicate option id', { ...ok, options: [ok.options[0], ok.options[0]] }, 'options.1.id'],
    ['one option only', { ...ok, options: [ok.options[0]] }, 'options'],
    ['no correct option', { ...ok, correct: [] }, 'correct'],
    ['unknown field', { ...ok, id: 'q1' }, ''],
  ])('rejects %s', (_n, v, path) => {
    expect(paths(v)).toContain(path);
  });
});
