import { z } from 'zod';

/*
 * Building blocks for GitHub hand-ins and checks (7a.6). Paths are always relative and can never
 * leave the repository (no "..", no leading "/"); patterns are plain "*" wildcards, never regexes,
 * so a teacher-written pattern cannot be slow or surprising.
 */

const SEGMENT = /^[\w\-.]+$/;
function relativePath(what: string) {
  return z
    .string()
    .max(200)
    .refine(
      (p) => p.split('/').every((s) => SEGMENT.test(s) && s !== '.' && s !== '..'),
      `${what}: a relative path inside the repo, like src/index.html (no "..", no leading or double "/")`,
    );
}

/** A file inside the repository, relative to the hand-in's folder (or the repo root). */
export const RepoPath = relativePath('File');

/** The folder the project lives in, e.g. "app" or "week-2/site"; checks look inside it. */
export const RepoFolder = relativePath('Folder');

export const BranchName = z
  .string()
  .regex(/^(?!-)(?!.*\.\.)[\w\-./]{1,100}$/, 'Invalid branch name');

/** "owner/name" on GitHub. */
export const GithubRepoRef = z
  .string()
  .max(140)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.\.?$)[\w.-]{1,100}$/,
    'Use owner/name, like stepwise-org/starter-site',
  );

/** A name with "*" wildcards, e.g. "stepwise-*" or "v1.*". At least one character that is not "*". */
export const NamePattern = z
  .string()
  .max(100)
  // Two linear checks (a single regex for "allowed chars, not only stars" can backtrack).
  .refine((s) => /^[\w\-.*/]+$/.test(s) && /[^*]/.test(s), {
    message: 'Letters, digits, "-", "_", ".", "/" and "*" wildcards only',
  });

/**
 * Whether `name` matches a "*" wildcard pattern (each "*" matches any run of characters,
 * including none). Greedy matching with one backtrack point: at worst pattern length x name
 * length steps, never exponential; no regular expressions are built.
 */
export function matchesNamePattern(
  pattern: string,
  name: string,
  opts: { caseInsensitive?: boolean } = {},
): boolean {
  const p = opts.caseInsensitive ? pattern.toLowerCase() : pattern;
  const n = opts.caseInsensitive ? name.toLowerCase() : name;
  let pi = 0;
  let ni = 0;
  let star = -1;
  let mark = 0;
  while (ni < n.length) {
    if (pi < p.length && p[pi] !== '*' && p[pi] === n[ni]) {
      pi++;
      ni++;
    } else if (pi < p.length && p[pi] === '*') {
      star = pi++;
      mark = ni;
    } else if (star !== -1) {
      pi = star + 1;
      ni = ++mark;
    } else return false;
  }
  while (pi < p.length && p[pi] === '*') pi++;
  return pi === p.length;
}

/** `path` inside `folder` (both relative), as a repo-root path. */
export function inFolder(folder: string | undefined, path: string): string {
  return folder ? `${folder.replace(/\/+$/, '')}/${path}` : path;
}
