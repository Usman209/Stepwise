import { z } from 'zod';
import { Key, LocalizedMedium } from './common';
import { FILE_KINDS } from './hand-in';
import { BranchName, NamePattern, RepoPath } from './github';

/*
 * Automatic checks. Each one targets a hand-in of the same type (`handInId`) and holds the rule
 * parameters. Teacher-only: answer keys and expected output live here, never in the hand-in.
 */

const base = { handInId: Key };

export const McAnswer = z.strictObject({
  questionId: Key,
  correct: z.array(Key).min(1).max(6),
  /** Shown after the learner answers. */
  explanation: LocalizedMedium.optional(),
});

export const MultipleChoiceCheck = z.strictObject({
  ...base,
  type: z.literal('multiple_choice'),
  /** Answer key for the hand-in's fixed questions (bank questions carry their own). */
  answers: z.array(McAnswer).max(20),
  /** Fraction of questions that must be right (0-1). */
  passMark: z.number().min(0).max(1),
});

const Term = z.string().trim().min(1).max(200);

export const ShortWrittenCheck = z
  .strictObject({
    ...base,
    type: z.literal('short_written'),
    minWords: z.int().min(1).max(2_000).optional(),
    /** Each term must appear (case-insensitive). A light completeness check, not grading. */
    mustMention: z.array(Term).max(20).optional(),
  })
  .refine((c) => c.minWords !== undefined || (c.mustMention?.length ?? 0) > 0, {
    message: 'Set minWords or mustMention',
  });

/** Dot path into a JSON response: keys and array indexes, e.g. "status" or "data.items.0.id". */
export const JsonPath = z
  .string()
  .max(200)
  .regex(
    /^[A-Za-z_][\w-]*(\.([A-Za-z_][\w-]*|\d+))*$/,
    'Use a dot path like "status" or "data.items.0.id"',
  );

/** A JSON value a field must equal: text, a number, true/false or null (no objects or arrays). */
export const JsonScalar = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);

export const LinkCheck = z.strictObject({
  ...base,
  type: z.literal('link'),
  expectStatus: z.int().min(100).max(599).default(200),
  /** Text the response body must contain (first 64 KB checked). */
  bodyContains: z.string().min(1).max(200).optional(),
  /** The response must be JSON with this field equal to this value. */
  jsonField: z.strictObject({ path: JsonPath, equals: JsonScalar }).optional(),
  /** The response must arrive within this many milliseconds. */
  maxResponseMs: z.int().min(100).max(30_000).optional(),
  path: z
    .string()
    .regex(/^\/[\w\-./]{0,199}$/, 'Must start with "/"')
    .optional(),
});
export type LinkCheck = z.infer<typeof LinkCheck>;

export const GithubRule = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('repo_exists') }),
  z.strictObject({ kind: z.literal('file_exists'), path: RepoPath }),
  z.strictObject({ kind: z.literal('file_absent'), path: RepoPath }),
  /** The file exists and contains this exact text (first 64 KB checked). */
  z.strictObject({
    kind: z.literal('file_contains'),
    path: RepoPath,
    text: z.string().min(1).max(200),
  }),
  z.strictObject({
    kind: z.literal('workflow_passed'),
    workflowFile: z
      .string()
      .regex(/^\.github\/workflows\/[\w\-.]+\.ya?ml$/, 'Expected .github/workflows/<name>.yml'),
  }),
  /** A pull request into this branch (default: the hand-in's branch) was merged after the step started. */
  z.strictObject({ kind: z.literal('pr_merged'), into: BranchName.optional() }),
  /** A tag exists; with a pattern, one whose name matches it (e.g. "v1.*"). */
  z.strictObject({ kind: z.literal('tag_exists'), pattern: NamePattern.optional() }),
]);
export const GITHUB_RULE_KINDS = [
  'repo_exists',
  'file_exists',
  'file_absent',
  'file_contains',
  'workflow_passed',
  'pr_merged',
  'tag_exists',
] as const satisfies readonly GithubRule['kind'][];
export type GithubRule = z.infer<typeof GithubRule>;

export const GithubRepoCheck = z.strictObject({
  ...base,
  type: z.literal('github_repo'),
  rules: z.array(GithubRule).min(1).max(20),
  /** The pinned commit must have been pushed after the learner started the step (push time, not author date). */
  requirePushAfterStepStart: z.boolean().default(true),
});

export const FileUploadCheck = z.strictObject({
  ...base,
  type: z.literal('file_upload'),
  minFiles: z.int().min(1).max(10).default(1),
  /** Every one of these kinds must be present among the uploaded files. */
  requireKinds: z.array(z.enum(FILE_KINDS)).max(FILE_KINDS.length).optional(),
});

export const PastedOutputCheck = z
  .strictObject({
    ...base,
    type: z.literal('pasted_output'),
    /** Plain substrings, not regular expressions (no ReDoS on learner input). */
    mustContain: z.array(Term).max(20).optional(),
    mustNotContain: z.array(Term).max(20).optional(),
    caseSensitive: z.boolean().default(false),
  })
  .refine((c) => (c.mustContain?.length ?? 0) + (c.mustNotContain?.length ?? 0) > 0, {
    message: 'Set mustContain or mustNotContain',
  });

export const CheckConfig = z.discriminatedUnion('type', [
  MultipleChoiceCheck,
  ShortWrittenCheck,
  LinkCheck,
  GithubRepoCheck,
  FileUploadCheck,
  PastedOutputCheck,
]);
export type CheckConfig = z.infer<typeof CheckConfig>;
