import type { GithubConfigDto, GithubRuleDto, QuizConfigDto, UrlConfigDto } from './check-configs';
import { SafeFetchError, safeFetch, type SafeFetchOptions } from './safe-fetch';

/** Outcome of an automated check. `error` = our side or a third party failed; not the learner's fault. */
export interface CheckResult {
  outcome: 'passed' | 'failed' | 'error';
  /** Small, learner-safe summary. Never a response body or a correct answer. */
  summary: Record<string, unknown>;
}

// ───────────── Quiz ─────────────

/** Grades server-side. The learner learns which questions were wrong, never the right options. */
export function gradeQuiz(config: QuizConfigDto, answers: number[][]): CheckResult {
  const correct = config.questions.map((q, i) => {
    const given = new Set(answers[i] ?? []);
    const want = new Set(q.correct);
    return given.size === want.size && [...want].every((c) => given.has(c));
  });
  const score = correct.filter(Boolean).length / config.questions.length;
  return {
    outcome: score >= config.passMark ? 'passed' : 'failed',
    summary: { score: Math.round(score * 100) / 100, passMark: config.passMark, correct },
  };
}

// ───────────── URL ─────────────

export async function runUrlCheck(
  config: UrlConfigDto,
  rawUrl: string,
  fetchOpts: SafeFetchOptions,
): Promise<CheckResult> {
  let target = rawUrl.trim();
  try {
    const u = new URL(target);
    // If the learner gave only the base URL, check the path the step asks for.
    if (config.pathHint && (u.pathname === '/' || u.pathname === '')) {
      u.pathname = config.pathHint;
      target = u.href;
    }
  } catch {
    return { outcome: 'failed', summary: { reason: 'BAD_URL' } };
  }
  try {
    const res = await safeFetch(target, fetchOpts);
    const statusOk = res.status === config.expectStatus;
    const bodyOk = !config.expectBodyContains || res.body.includes(config.expectBodyContains);
    return {
      outcome: statusOk && bodyOk ? 'passed' : 'failed',
      summary: {
        checkedUrl: res.finalUrl,
        status: res.status,
        expectStatus: config.expectStatus,
        ...(config.expectBodyContains ? { bodyMatched: bodyOk } : {}),
      },
    };
  } catch (e) {
    const reason = e instanceof SafeFetchError ? e.reason : 'CONNECTION_FAILED';
    // The learner's app being down or unreachable is a failed check, not a platform error.
    return { outcome: 'failed', summary: { checkedUrl: target, reason } };
  }
}

// ───────────── GitHub ─────────────

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** Accepts https://github.com/owner/repo(.git)(/...) and returns owner/repo, or null. */
export function parseGithubRepo(raw: string): { owner: string; repo: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(u.hostname))
    return null;
  const [owner, repoRaw] = u.pathname.split('/').filter(Boolean);
  const repo = repoRaw?.replace(/\.git$/, '');
  if (!owner || !repo || !OWNER.test(owner) || !REPO.test(repo) || repo === '.' || repo === '..') {
    return null;
  }
  return { owner, repo };
}

export interface GithubClientOptions {
  apiUrl: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

type ApiResult =
  { kind: 'ok'; json: unknown } | { kind: 'missing' } | { kind: 'error'; status: number };

async function gh(path: string, o: GithubClientOptions): Promise<ApiResult> {
  const f = o.fetchImpl ?? fetch;
  try {
    const res = await f(`${o.apiUrl}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'StepwiseCheck/1.0',
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
      },
      signal: AbortSignal.timeout(o.timeoutMs ?? 8_000),
      redirect: 'follow',
    });
    if (res.ok) return { kind: 'ok', json: await res.json().catch(() => null) };
    // 404 is a real answer ("not there", or private). 403/429/5xx are rate limits or outages.
    if (res.status === 404) return { kind: 'missing' };
    return { kind: 'error', status: res.status };
  } catch {
    return { kind: 'error', status: 0 };
  }
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function evalRule(
  rule: GithubRuleDto,
  base: string,
  o: GithubClientOptions,
): Promise<{ ok: boolean } | { error: number }> {
  switch (rule.kind) {
    case 'repo_exists': {
      const r = await gh(base, o);
      return r.kind === 'error' ? { error: r.status } : { ok: r.kind === 'ok' };
    }
    case 'file_exists':
    case 'file_absent': {
      const r = await gh(`${base}/contents/${enc(rule.path!)}`, o);
      if (r.kind === 'error') return { error: r.status };
      const present = r.kind === 'ok';
      return { ok: rule.kind === 'file_exists' ? present : !present };
    }
    case 'workflow_passed': {
      const file = rule.workflowFile!.split('/').pop()!;
      const r = await gh(
        `${base}/actions/workflows/${encodeURIComponent(file)}/runs?per_page=1&status=completed`,
        o,
      );
      if (r.kind === 'error') return { error: r.status };
      type Runs = { workflow_runs?: { conclusion?: string | null }[] } | null;
      const runs = r.kind === 'ok' ? ((r.json as Runs)?.workflow_runs ?? []) : [];
      return { ok: runs[0]?.conclusion === 'success' };
    }
  }
}

export async function runGithubCheck(
  config: GithubConfigDto,
  repoUrl: string,
  o: GithubClientOptions,
): Promise<CheckResult> {
  const parsed = parseGithubRepo(repoUrl);
  if (!parsed) return { outcome: 'failed', summary: { reason: 'BAD_REPO_URL' } };
  const base = `/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;

  // The repo must be reachable before file/workflow rules mean anything.
  const repo = await gh(base, o);
  if (repo.kind === 'error') return { outcome: 'error', summary: { reason: 'GITHUB_UNAVAILABLE' } };
  if (repo.kind === 'missing') {
    return {
      outcome: 'failed',
      summary: { repo: `${parsed.owner}/${parsed.repo}`, reason: 'REPO_NOT_FOUND' },
    };
  }

  const rules: { kind: string; path?: string; ok: boolean }[] = [];
  for (const rule of config.rules) {
    const r = rule.kind === 'repo_exists' ? { ok: true } : await evalRule(rule, base, o);
    if ('error' in r) return { outcome: 'error', summary: { reason: 'GITHUB_UNAVAILABLE' } };
    rules.push({ kind: rule.kind, path: rule.path ?? rule.workflowFile, ok: r.ok });
  }
  return {
    outcome: rules.every((r) => r.ok) ? 'passed' : 'failed',
    summary: { repo: `${parsed.owner}/${parsed.repo}`, rules },
  };
}
