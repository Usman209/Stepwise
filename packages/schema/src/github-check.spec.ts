import { GithubRepoCheck } from './check';
import { GithubRepoHandIn } from './hand-in';
import { RepoPath, matchesNamePattern, GithubRepoRef, NamePattern } from './github';
import { evaluateGithubCheck, filesToRead, type RepoFacts } from './github-check';

const START = '2026-12-01T10:00:00Z';
const handIn = (extra: Record<string, unknown> = {}) =>
  GithubRepoHandIn.parse({ id: 'repo', type: 'github_repo', prompt: { en: 'Link it' }, ...extra });
const check = (rules: unknown[], extra: Record<string, unknown> = {}) =>
  GithubRepoCheck.parse({ type: 'github_repo', handInId: 'repo', rules, ...extra });
const facts: RepoFacts = {
  repo: 'learner/stepwise-site',
  files: ['site/index.html', 'site/style.css', 'README.md'],
  contents: { 'site/index.html': '<html><body>Hello</body></html>' },
  workflows: [{ file: '.github/workflows/ci.yml', passed: true }],
  mergedPullRequests: [
    { into: 'main', mergedAt: '2026-11-30T09:00:00Z' },
    { into: 'release', mergedAt: '2026-12-02T09:00:00Z' },
  ],
  tags: ['v0.9', 'v1.2'],
  pushedAt: '2026-12-01T11:00:00Z',
};
const verdicts = (c: ReturnType<typeof check>, h = handIn(), f = facts) =>
  evaluateGithubCheck(c, h, f, START).map((r) => [r.criterion, r.passed]);

describe('GitHub building blocks (7a.6)', () => {
  it.each(['../secret', 'a/../b', '/etc/passwd', 'a//b', './a', 'a/', ''])(
    'RepoPath rejects %j',
    (p) => {
      expect(RepoPath.safeParse(p).success).toBe(false);
    },
  );
  it.each(['index.html', 'src/app.js', '.github/workflows/ci.yml', '.env.example'])(
    'RepoPath accepts %j',
    (p) => {
      expect(RepoPath.safeParse(p).success).toBe(true);
    },
  );
  it('repo refs and name patterns', () => {
    expect(GithubRepoRef.safeParse('stepwise-org/starter-site').success).toBe(true);
    for (const bad of ['starter', 'org/..', '-org/x', 'org/x y'])
      expect(GithubRepoRef.safeParse(bad).success).toBe(false);
    expect(NamePattern.safeParse('stepwise-*').success).toBe(true);
    for (const bad of ['*', '**', 'a b', 'v[1]'])
      expect(NamePattern.safeParse(bad).success).toBe(false);
  });
  it.each([
    ['stepwise-*', 'stepwise-site', true],
    ['stepwise-*', 'Stepwise-Site', false],
    ['*-site', 'my-site', true],
    ['v1.*', 'v1.2', true],
    ['v1.*', 'v10.2', false],
    ['a*b*c', 'axxbyyc', true],
    ['a*b*c', 'axxbyy', false],
    ['exact', 'exact', true],
  ])('matchesNamePattern(%j, %j) = %p', (p, n, ok) => {
    expect(matchesNamePattern(p, n)).toBe(ok);
  });
  it('matches case-insensitively when asked, and stays fast on hostile input', () => {
    expect(matchesNamePattern('stepwise-*', 'Stepwise-Site', { caseInsensitive: true })).toBe(true);
    const t = Date.now();
    expect(matchesNamePattern('a*a*a*a*a*a*a*b', 'a'.repeat(5000))).toBe(false);
    expect(Date.now() - t).toBeLessThan(500);
  });
});

describe('evaluateGithubCheck', () => {
  it('reads paths inside the hand-in folder', () => {
    const c = check([
      { kind: 'file_exists', path: 'index.html' },
      { kind: 'file_absent', path: 'secrets.txt' },
      { kind: 'file_contains', path: 'index.html', text: '<body>' },
      { kind: 'file_contains', path: 'style.css', text: 'color' },
    ]);
    const h = handIn({ folder: 'site' });
    expect(filesToRead(c, h)).toEqual(['site/index.html', 'site/style.css']);
    expect(verdicts(c, h)).toEqual([
      ['file_exists', true],
      ['file_absent', true],
      ['file_contains', true],
      ['file_contains', false],
      ['pushed_after_start', true],
    ]);
    // Without the folder the same paths are looked up at the root.
    expect(verdicts(c).slice(0, 1)).toEqual([['file_exists', false]]);
  });

  it('CI, PR merged after start (into the hand-in branch by default), tags', () => {
    const c = check(
      [
        { kind: 'workflow_passed', workflowFile: '.github/workflows/ci.yml' },
        { kind: 'workflow_passed', workflowFile: '.github/workflows/deploy.yml' },
        { kind: 'pr_merged' },
        { kind: 'pr_merged', into: 'release' },
        { kind: 'tag_exists' },
        { kind: 'tag_exists', pattern: 'v1.*' },
        { kind: 'tag_exists', pattern: 'v2.*' },
      ],
      { requirePushAfterStepStart: false },
    );
    expect(verdicts(c)).toEqual([
      ['workflow_passed', true],
      ['workflow_passed', false],
      ['pr_merged', false], // merged into main before the step started
      ['pr_merged', true],
      ['tag_exists', true],
      ['tag_exists', true],
      ['tag_exists', false],
    ]);
  });

  it('repository name pattern and push time', () => {
    const c = check([{ kind: 'repo_exists' }]);
    expect(verdicts(c, handIn({ repoNamePattern: 'stepwise-*' }))).toEqual([
      ['repo_exists', true],
      ['repo_name', true],
      ['pushed_after_start', true],
    ]);
    expect(verdicts(c, handIn({ repoNamePattern: 'week2-*' }))[1]).toEqual(['repo_name', false]);
    expect(verdicts(c, handIn(), { ...facts, pushedAt: '2026-12-01T09:59:59Z' })[1]).toEqual([
      'pushed_after_start',
      false,
    ]);
    expect(verdicts(c, handIn(), { ...facts, pushedAt: null })[1]).toEqual([
      'pushed_after_start',
      false,
    ]);
  });

  it('a missing repository fails every rule', () => {
    const c = check([{ kind: 'repo_exists' }, { kind: 'file_absent', path: 'x' }]);
    const r = evaluateGithubCheck(c, handIn(), { ...facts, repo: null }, START);
    expect(r.every((x) => !x.passed && x.actual === 'repository not found or not public')).toBe(
      true,
    );
  });

  it('hand-in accepts template, name pattern and folder; rejects unsafe ones', () => {
    expect(
      handIn({
        templateRepo: 'stepwise-org/starter',
        repoNamePattern: 'stepwise-*',
        folder: 'site',
      }),
    ).toMatchObject({ branch: 'main', templateRepo: 'stepwise-org/starter', folder: 'site' });
    for (const bad of [{ folder: '../x' }, { templateRepo: 'nope' }, { branch: 'a..b' }])
      expect(
        GithubRepoHandIn.safeParse({ id: 'r', type: 'github_repo', prompt: { en: 'x' }, ...bad })
          .success,
      ).toBe(false);
  });
});

describe('validation stays fast on long hostile input', () => {
  it('NamePattern and RepoPath', () => {
    const t = Date.now();
    expect(NamePattern.safeParse('a'.repeat(100_000) + ' ').success).toBe(false);
    expect(RepoPath.safeParse('a/'.repeat(50_000)).success).toBe(false);
    expect(Date.now() - t).toBeLessThan(500);
  });
});
