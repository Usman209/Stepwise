import { normalizedGain, summarizeGain } from '../assessments/gain';
import { certificateName } from '../certificates/cert-name';
import { groupCount, rotateRoles, snakeDraft } from '../cohorts/grouping';
import { stuckReasons } from './stuck';

describe('grouping', () => {
  it('picks a group count that respects min/max sizes', () => {
    expect(groupCount(0, 3, 5)).toBe(0);
    expect(groupCount(4, 3, 5)).toBe(1);
    expect(groupCount(10, 3, 5)).toBe(2);
    expect(groupCount(11, 3, 5)).toBe(3);
    expect(groupCount(16, 3, 5)).toBe(4);
  });

  it('snake-drafts so strong learners are spread across groups', () => {
    const ls = [90, 80, 70, 60, 50, 40].map((s, i) => ({ id: `l${i}`, score: s }));
    const groups = snakeDraft(ls, 2);
    expect(groups.map((g) => g.map((l) => l.score))).toEqual([
      [90, 60, 50],
      [80, 70, 40],
    ]);
  });

  it('puts learners without a pre-test last', () => {
    const groups = snakeDraft(
      [
        { id: 'a', score: null },
        { id: 'b', score: 10 },
      ],
      2,
    );
    expect(groups[0][0].id).toBe('b');
  });

  it('rotates roles so each member does each role across projects', () => {
    const a = rotateRoles(['m1', 'm2', 'm3'], ['p1', 'p2', 'p3']);
    const m1 = a.filter((x) => x.enrollmentId === 'm1').map((x) => x.role);
    expect(new Set(m1)).toEqual(new Set(['builder', 'reviewer', 'fixer']));
    const p1 = a.filter((x) => x.projectId === 'p1').map((x) => x.role);
    expect(new Set(p1).size).toBe(3);
  });
});

describe('stuckReasons', () => {
  const base = {
    state: 'attempted' as const,
    attemptCount: 0,
    hintsUsed: 0,
    hintLimit: 3,
    failedChecks: 0,
    lastActivityAt: new Date(),
  };
  it('is empty for passed or locked steps', () => {
    expect(stuckReasons({ ...base, state: 'passed', attemptCount: 9 })).toEqual([]);
    expect(stuckReasons({ ...base, state: 'locked' })).toEqual([]);
  });
  it('lists each signal', () => {
    const old = new Date(Date.now() - 49 * 3_600_000);
    expect(
      stuckReasons({
        ...base,
        attemptCount: 3,
        hintsUsed: 3,
        failedChecks: 2,
        lastActivityAt: old,
      }),
    ).toEqual(['many_attempts', 'hints_exhausted', 'failed_checks', 'inactive']);
  });
  it('does not flag steps that have no hints', () => {
    expect(stuckReasons({ ...base, hintLimit: 0 })).toEqual([]);
  });
});

describe('learning gain', () => {
  it('computes normalized gain', () => {
    expect(normalizedGain(0.5, 0.75)).toBe(0.5);
    expect(normalizedGain(1, 1)).toBeNull();
  });
  it('summarizes only learners with both tests', () => {
    expect(
      summarizeGain([
        { pre: 0.5, post: 1 },
        { pre: 0, post: 0.5 },
        { pre: 0.2, post: null },
      ]),
    ).toEqual({
      learners: 3,
      withPre: 3,
      withBoth: 2,
      avgPre: 0.25,
      avgPost: 0.75,
      avgNormalizedGain: 0.75,
    });
  });
});

describe('certificateName', () => {
  it('uses first name + last initial without consent', () => {
    expect(certificateName('Ayesha Khan', false)).toBe('Ayesha K.');
    expect(certificateName('Muhammad Ali Raza', false)).toBe('Muhammad R.');
  });
  it('uses the full name with consent, and single names as-is', () => {
    expect(certificateName('Ayesha Khan', true)).toBe('Ayesha Khan');
    expect(certificateName('Zara', false)).toBe('Zara');
  });
});
