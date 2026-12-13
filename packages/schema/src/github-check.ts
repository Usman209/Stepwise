import type { z } from 'zod';
import type { GithubRepoCheck, GithubRule } from './check';
import { inFolder, matchesNamePattern } from './github';
import type { GithubRepoHandIn } from './hand-in';

/*
 * Pure evaluation of a GitHub check against facts already fetched for the pinned commit
 * (fetching is the checker's job, 7c). Shared by the automatic check and the dry-run preview,
 * so both read rules, folders and dates the same way.
 */

/** Only the start of a file is searched by file_contains. */
export const REPO_FILE_LIMIT = 64 * 1024;

export interface RepoFacts {
  /** "owner/name" of the learner's repository; null when it does not exist or is not public. */
  repo: string | null;
  /** Every file path in the pinned commit (repo-root relative). */
  files: readonly string[];
  /** Text of the files `filesToRead` asked for; null when missing or not text. */
  contents: Readonly<Record<string, string | null>>;
  /** Workflow runs for the pinned commit. */
  workflows: readonly { file: string; passed: boolean }[];
  /** Merged pull requests of the repository. */
  mergedPullRequests: readonly { into: string; mergedAt: string }[];
  tags: readonly string[];
  /** When the pinned commit was pushed (not its author date, which the author controls). */
  pushedAt: string | null;
}

export type GithubCriterion = GithubRule['kind'] | 'repo_name' | 'pushed_after_start';

export interface GithubCriterionResult {
  criterion: GithubCriterion;
  passed: boolean;
  expected: string;
  actual: string;
}

type Check = z.infer<typeof GithubRepoCheck>;
type HandIn = z.infer<typeof GithubRepoHandIn>;

/** Repo-root paths whose text the checker must fetch for this check (file_contains rules). */
export function filesToRead(check: Check, handIn: HandIn): string[] {
  return [
    ...new Set(
      check.rules.flatMap((r) =>
        r.kind === 'file_contains' ? [inFolder(handIn.folder, r.path)] : [],
      ),
    ),
  ];
}

/** One result per rule (in order), then the repository-name and push-time rules when set. */
export function evaluateGithubCheck(
  check: Check,
  handIn: HandIn,
  facts: RepoFacts,
  stepStartedAt: string,
): GithubCriterionResult[] {
  const exists = facts.repo !== null;
  const files = new Set(facts.files);
  const started = Date.parse(stepStartedAt);
  const at = (path: string) => inFolder(handIn.folder, path);
  const result = (
    criterion: GithubCriterion,
    passed: boolean,
    expected: string,
    actual: string,
  ) => ({
    criterion,
    passed: exists && passed,
    expected,
    actual: exists ? actual : 'repository not found or not public',
  });

  const out = check.rules.map((rule): GithubCriterionResult => {
    switch (rule.kind) {
      case 'repo_exists':
        return result(rule.kind, true, 'a public repository', facts.repo ?? '');
      case 'file_exists': {
        const has = files.has(at(rule.path));
        return result(rule.kind, has, at(rule.path), has ? 'present' : 'missing');
      }
      case 'file_absent': {
        const has = files.has(at(rule.path));
        return result(rule.kind, !has, `no ${at(rule.path)}`, has ? 'present' : 'absent');
      }
      case 'file_contains': {
        const text = facts.contents[at(rule.path)];
        const found =
          typeof text === 'string' && text.slice(0, REPO_FILE_LIMIT).includes(rule.text);
        return result(
          rule.kind,
          found,
          `${at(rule.path)} contains "${rule.text}"`,
          text == null ? 'file missing' : found ? 'found' : 'not found',
        );
      }
      case 'workflow_passed': {
        const run = facts.workflows.find((w) => w.file === rule.workflowFile);
        return result(
          rule.kind,
          !!run?.passed,
          `${rule.workflowFile} passed`,
          run ? (run.passed ? 'passed' : 'failed') : 'no run for this commit',
        );
      }
      case 'pr_merged': {
        const into = rule.into ?? handIn.branch;
        const merged = facts.mergedPullRequests.some(
          (pr) => pr.into === into && Date.parse(pr.mergedAt) >= started,
        );
        return result(
          rule.kind,
          merged,
          `a pull request merged into ${into} after the step started`,
          merged ? 'merged' : 'none',
        );
      }
      case 'tag_exists': {
        const tag = facts.tags.find((t) => !rule.pattern || matchesNamePattern(rule.pattern, t));
        return result(
          rule.kind,
          !!tag,
          rule.pattern ? `a tag like ${rule.pattern}` : 'a tag',
          tag ?? 'none',
        );
      }
    }
  });

  if (handIn.repoNamePattern) {
    const name = facts.repo?.split('/')[1] ?? '';
    out.push(
      result(
        'repo_name',
        matchesNamePattern(handIn.repoNamePattern, name, { caseInsensitive: true }),
        `a repository named like ${handIn.repoNamePattern}`,
        name,
      ),
    );
  }
  if (check.requirePushAfterStepStart) {
    const pushed = facts.pushedAt ? Date.parse(facts.pushedAt) : NaN;
    out.push(
      result(
        'pushed_after_start',
        pushed >= started,
        'pushed after the step started',
        facts.pushedAt ?? 'unknown push time',
      ),
    );
  }
  return out;
}
