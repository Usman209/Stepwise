import { createHash } from 'node:crypto';
import {
  HandInAnswers,
  Snapshot,
  type HandInAnswer,
  type HandInConfig,
  type SnapshotItem,
  type StepDefinition,
} from '@stepwise/schema';
import { parseGithubRepo } from '../checks/validators';
import type { StorageProvider } from '../storage/storage-provider';
import { inspectFile } from './file-inspect';
import { GithubSourceError, type GithubSource } from './github-source';
import type { LinkFetcher } from './link-fetcher';

/*
 * Freezes what a learner hands in into a Snapshot (Task 0.7). Reviewers, checks and appeals
 * all read this, never live state. Deterministic: the same answers, the same external facts
 * (commit, file bytes, link result) and the same clock give a byte-identical snapshot,
 * whatever order the answers or files arrived in.
 */

export interface SnapshotIssue {
  /** Dotted path into the answers, e.g. "repo.repoUrl" or "answers.files.0". */
  path: string;
  message: string;
}

/** The learner's answers do not fit the step. Not retryable as-is. */
export class SnapshotInputError extends Error {
  constructor(readonly issues: SnapshotIssue[]) {
    super(`Invalid hand-in: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    this.name = 'SnapshotInputError';
  }
}

/** Something outside the learner's control failed (GitHub down, push not yet visible). Retry. */
export class SnapshotUnavailableError extends Error {
  constructor(
    readonly code: string,
    readonly handInId: string,
  ) {
    super(`${handInId}: ${code}`);
    this.name = 'SnapshotUnavailableError';
  }
}

export interface SnapshotDeps {
  github: GithubSource;
  storage: StorageProvider;
  links: LinkFetcher;
  now: () => Date;
}

export interface SnapshotContext {
  /** Every uploaded file must live under this prefix (the learner's own upload area). */
  uploadKeyPrefix: string;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
/** Same text, same hash on every OS and keyboard: Unicode NFC and "\n" line endings. */
const normalizeText = (s: string) => s.normalize('NFC').replace(/\r\n?/g, '\n');
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Answer<T extends HandInAnswer['type']> = Extract<HandInAnswer, { type: T }>;
type Config<T extends HandInConfig['type']> = Extract<HandInConfig, { type: T }>;

export class SnapshotBuilder {
  constructor(private readonly deps: SnapshotDeps) {}

  async build(step: StepDefinition, raw: unknown, ctx: SnapshotContext): Promise<Snapshot> {
    const parsed = HandInAnswers.safeParse(raw);
    if (!parsed.success) {
      throw new SnapshotInputError(
        parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    }
    const answers = new Map(parsed.data.map((a) => [a.handInId, a]));
    const issues: SnapshotIssue[] = [];

    for (const a of parsed.data) {
      const h = step.handIn.find((x) => x.id === a.handInId);
      if (!h) issues.push({ path: a.handInId, message: 'This step has no such hand-in' });
      else if (h.type !== a.type) {
        issues.push({ path: `${a.handInId}.type`, message: `Expected ${h.type}` });
      }
    }
    for (const h of step.handIn) {
      if (h.required && !answers.has(h.id)) issues.push({ path: h.id, message: 'Required' });
    }
    if (issues.length) throw new SnapshotInputError(issues);

    // Cheap local validation for every item first, so the learner sees all mistakes at once
    // and no external call is made for an answer that is going to be rejected anyway.
    const present = step.handIn.filter((h) => answers.has(h.id));
    for (const h of present) issues.push(...this.validate(h, answers.get(h.id)!, ctx));
    if (issues.length) throw new SnapshotInputError(issues);

    // Items follow the step's hand-in order, never the order the client sent them in.
    const takenAt = this.deps.now().toISOString();
    const items: SnapshotItem[] = [];
    for (const h of present) items.push(await this.freeze(h, answers.get(h.id)!, takenAt, issues));
    if (issues.length) throw new SnapshotInputError(issues);

    return Snapshot.parse({ takenAt, items });
  }

  private validate(h: HandInConfig, a: HandInAnswer, ctx: SnapshotContext): SnapshotIssue[] {
    const out: SnapshotIssue[] = [];
    const add = (path: string, message: string) => out.push({ path: `${h.id}.${path}`, message });
    switch (h.type) {
      case 'multiple_choice': {
        const seen = new Set<string>();
        (a as Answer<'multiple_choice'>).answers.forEach((ans, i) => {
          const q = h.questions.find((x) => x.id === ans.questionId);
          if (!q) return add(`answers.${i}.questionId`, 'No such question');
          if (seen.has(q.id)) return add(`answers.${i}.questionId`, 'Answered twice');
          seen.add(q.id);
          if (new Set(ans.selected).size !== ans.selected.length) {
            add(`answers.${i}.selected`, 'An option is selected twice');
          }
          if (!q.multiSelect && ans.selected.length > 1) {
            add(`answers.${i}.selected`, 'Pick one option');
          }
          ans.selected.forEach((o, j) => {
            if (!q.options.some((x) => x.id === o))
              add(`answers.${i}.selected.${j}`, 'No such option');
          });
        });
        h.questions.forEach((q) => {
          if (!seen.has(q.id)) add('answers', `Question ${q.id} is not answered`);
        });
        break;
      }
      case 'short_written': {
        const n = words((a as Answer<'short_written'>).text);
        if (n === 0) add('text', 'Write your answer');
        else if (n < h.minWords) add('text', `Write at least ${h.minWords} words`);
        else if (n > h.maxWords) add('text', `Write at most ${h.maxWords} words`);
        break;
      }
      case 'pasted_output': {
        const text = normalizeText((a as Answer<'pasted_output'>).text);
        if (!text.trim()) add('text', 'Paste the output');
        else if (text.length > h.maxChars) add('text', `At most ${h.maxChars} characters`);
        break;
      }
      case 'link': {
        const why = linkProblem((a as Answer<'link'>).url);
        if (why) add('url', why);
        break;
      }
      case 'github_repo': {
        if (!parseGithubRepo((a as Answer<'github_repo'>).repoUrl)) {
          add('repoUrl', 'Use a link like https://github.com/you/repo');
        }
        break;
      }
      case 'file_upload': {
        const files = (a as Answer<'file_upload'>).files;
        if (files.length > h.maxFiles) add('files', `At most ${h.maxFiles} files`);
        const keys = new Set<string>();
        files.forEach((f, i) => {
          if (keys.has(f.storageKey)) add(`files.${i}.storageKey`, 'Same file twice');
          keys.add(f.storageKey);
          // Never freeze someone else's upload into this learner's snapshot.
          if (!f.storageKey.startsWith(ctx.uploadKeyPrefix) || f.storageKey.includes('..')) {
            add(`files.${i}.storageKey`, 'Not one of your uploads');
          }
          if (!safeFileName(f.fileName)) add(`files.${i}.fileName`, 'Invalid file name');
        });
        break;
      }
    }
    return out;
  }

  private async freeze(
    h: HandInConfig,
    a: HandInAnswer,
    takenAt: string,
    issues: SnapshotIssue[],
  ): Promise<SnapshotItem> {
    switch (h.type) {
      case 'multiple_choice': {
        const given = (a as Answer<'multiple_choice'>).answers;
        return {
          handInId: h.id,
          type: 'multiple_choice',
          answers: h.questions.map((q) => {
            const sel = new Set(given.find((g) => g.questionId === q.id)!.selected);
            return {
              questionId: q.id,
              selected: q.options.map((o) => o.id).filter((o) => sel.has(o)),
            };
          }),
        };
      }
      case 'short_written':
      case 'pasted_output': {
        const text = normalizeText((a as Answer<'short_written'>).text);
        return { handInId: h.id, type: h.type, text, sha256: sha256(text) };
      }
      case 'link': {
        const url = new URL((a as Answer<'link'>).url.trim()).toString();
        return {
          handInId: h.id,
          type: 'link',
          url,
          fetchedAt: takenAt,
          result: await this.deps.links.fetch(url),
        };
      }
      case 'github_repo':
        return this.freezeGithub(h, a as Answer<'github_repo'>);
      case 'file_upload':
        return this.freezeFiles(h, a as Answer<'file_upload'>, issues);
    }
  }

  private async freezeGithub(
    h: Config<'github_repo'>,
    a: Answer<'github_repo'>,
  ): Promise<SnapshotItem> {
    const { owner, repo } = parseGithubRepo(a.repoUrl)!;
    try {
      const pin = await this.deps.github.pin({ owner, repo, branch: h.branch });
      return { handInId: h.id, type: 'github_repo', owner, repo, branch: h.branch, ...pin };
    } catch (e) {
      if (e instanceof GithubSourceError && e.learnerFault) {
        const message = {
          REPO_NOT_FOUND: 'Repository not found. Is it public, and is the link right?',
          BRANCH_NOT_FOUND: `Branch "${h.branch}" not found. Did you push to it?`,
          REPO_NOT_PUBLIC: 'The repository must be public',
        }[e.code as 'REPO_NOT_FOUND' | 'BRANCH_NOT_FOUND' | 'REPO_NOT_PUBLIC'];
        throw new SnapshotInputError([{ path: `${h.id}.repoUrl`, message }]);
      }
      throw new SnapshotUnavailableError(
        e instanceof GithubSourceError ? e.code : 'GITHUB_UNAVAILABLE',
        h.id,
      );
    }
  }

  private async freezeFiles(
    h: Config<'file_upload'>,
    a: Answer<'file_upload'>,
    issues: SnapshotIssue[],
  ): Promise<SnapshotItem> {
    const files = [...a.files].sort((x, y) => byString(x.storageKey, y.storageKey));
    const out: Extract<SnapshotItem, { type: 'file_upload' }>['files'] = [];
    for (const f of files) {
      const i = a.files.indexOf(f);
      const add = (message: string) => issues.push({ path: `${h.id}.files.${i}`, message });
      const stream = await this.deps.storage.getObjectStream(f.storageKey);
      if (!stream) {
        add('Upload not found. Please upload it again.');
        continue;
      }
      const info = await inspectFile(stream, h.maxSizeBytes);
      if (info.sizeBytes > h.maxSizeBytes) add(`File is larger than ${h.maxSizeBytes} bytes`);
      else if (!info.kind || !h.accept.includes(info.kind)) {
        add(`File type not accepted here (allowed: ${h.accept.join(', ')})`);
      } else {
        out.push({ storageKey: f.storageKey, fileName: f.fileName, ...info, kind: info.kind });
      }
    }
    return { handInId: h.id, type: 'file_upload', files: out };
  }
}

function linkProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return 'Not a valid link';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'Use an http or https link';
  if (u.username || u.password) return 'Remove the user name or password from the link';
  if (u.toString().length > 2_000) return 'Link is too long';
  return null;
}

function safeFileName(name: string): boolean {
  const control = [...name].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);
  return name.trim() === name && !control && !/[/\\]/.test(name) && name !== '.' && name !== '..';
}
