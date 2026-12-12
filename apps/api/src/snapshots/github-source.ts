/*
 * Resolves a branch to the exact commit that is frozen into a snapshot.
 */

export interface GithubRef {
  owner: string;
  repo: string;
  branch: string;
}

export interface GithubCommitPin {
  commitSha: string;
  treeSha: string;
  /** When this commit was pushed to the branch (from GitHub's push activity). */
  pushedAt: string;
}

export type GithubSourceFailure =
  /** Learner's fault: wrong URL, branch, or the repo is private. */
  | 'REPO_NOT_FOUND'
  | 'BRANCH_NOT_FOUND'
  | 'REPO_NOT_PUBLIC'
  /** Ours or GitHub's: retry later. */
  | 'PUSH_TIME_UNKNOWN'
  | 'GITHUB_UNAVAILABLE';

export class GithubSourceError extends Error {
  constructor(readonly code: GithubSourceFailure) {
    super(code);
    this.name = 'GithubSourceError';
  }

  get learnerFault() {
    return (
      this.code === 'REPO_NOT_FOUND' ||
      this.code === 'BRANCH_NOT_FOUND' ||
      this.code === 'REPO_NOT_PUBLIC'
    );
  }
}

export interface GithubSource {
  /** Throws GithubSourceError. */
  pin(ref: GithubRef): Promise<GithubCommitPin>;
}

export interface HttpGithubSourceOptions {
  apiUrl: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const SHA = /^[a-f0-9]{40}$/;

/** GitHub REST implementation. Not called in tests (they use FakeGithubSource). */
export class HttpGithubSource implements GithubSource {
  constructor(private readonly o: HttpGithubSourceOptions) {}

  private async get(path: string): Promise<{ status: number; json: unknown }> {
    const f = this.o.fetchImpl ?? fetch;
    try {
      const res = await f(`${this.o.apiUrl}${path}`, {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'StepwiseSnapshot/1.0',
          ...(this.o.token ? { authorization: `Bearer ${this.o.token}` } : {}),
        },
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 8_000),
      });
      return { status: res.status, json: res.ok ? await res.json().catch(() => null) : null };
    } catch {
      return { status: 0, json: null };
    }
  }

  async pin({ owner, repo, branch }: GithubRef): Promise<GithubCommitPin> {
    const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

    const r = await this.get(base);
    if (r.status === 404) throw new GithubSourceError('REPO_NOT_FOUND');
    if (r.status !== 200) throw new GithubSourceError('GITHUB_UNAVAILABLE');
    // A token can see private repos; hand-ins must be public (locked decision).
    if ((r.json as { private?: boolean } | null)?.private !== false) {
      throw new GithubSourceError('REPO_NOT_PUBLIC');
    }

    const b = await this.get(`${base}/branches/${encodeURIComponent(branch)}`);
    if (b.status === 404) throw new GithubSourceError('BRANCH_NOT_FOUND');
    if (b.status !== 200) throw new GithubSourceError('GITHUB_UNAVAILABLE');
    type Branch = { commit?: { sha?: string; commit?: { tree?: { sha?: string } } } } | null;
    const commitSha = (b.json as Branch)?.commit?.sha ?? '';
    const treeSha = (b.json as Branch)?.commit?.commit?.tree?.sha ?? '';
    if (!SHA.test(commitSha) || !SHA.test(treeSha)) {
      throw new GithubSourceError('GITHUB_UNAVAILABLE');
    }

    // Push time, not author/committer date (both are set by the learner's machine).
    const ref = encodeURIComponent(`refs/heads/${branch}`);
    const a = await this.get(`${base}/activity?ref=${ref}&activity_type=push&per_page=30`);
    if (a.status !== 200) throw new GithubSourceError('GITHUB_UNAVAILABLE');
    type Activity = { after?: string; timestamp?: string }[] | null;
    const push = ((a.json as Activity) ?? []).find((e) => e.after === commitSha);
    const pushedAt = push?.timestamp ? new Date(push.timestamp) : null;
    // The activity feed can lag a fresh push; the caller asks the learner to retry.
    if (!pushedAt || Number.isNaN(pushedAt.getTime())) {
      throw new GithubSourceError('PUSH_TIME_UNKNOWN');
    }
    return { commitSha, treeSha, pushedAt: pushedAt.toISOString() };
  }
}

/** Test double: answers from a table keyed by "owner/repo@branch". */
export class FakeGithubSource implements GithubSource {
  readonly calls: GithubRef[] = [];
  constructor(private readonly table: Record<string, GithubCommitPin | GithubSourceFailure>) {}

  pin(ref: GithubRef): Promise<GithubCommitPin> {
    this.calls.push(ref);
    const row = this.table[`${ref.owner}/${ref.repo}@${ref.branch}`] ?? 'REPO_NOT_FOUND';
    return typeof row === 'string'
      ? Promise.reject(new GithubSourceError(row))
      : Promise.resolve(row);
  }
}
