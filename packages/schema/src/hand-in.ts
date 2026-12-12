import { z } from 'zod';
import { Key, LocalizedMedium, LocalizedShort, LocalizedText, flagDuplicates } from './common';

/*
 * What the learner hands in. Learner-visible: never put answers or solution text here
 * (answer keys belong to the matching CheckConfig).
 */

const base = {
  id: Key,
  /** What to hand in, shown to the learner. */
  prompt: LocalizedText,
  required: z.boolean().default(true),
};

export const McOption = z.strictObject({ id: Key, label: LocalizedShort });

export const McQuestion = z
  .strictObject({
    id: Key,
    prompt: LocalizedMedium,
    options: z.array(McOption).min(2).max(6),
    /** Learner may pick more than one option. */
    multiSelect: z.boolean().default(false),
  })
  .superRefine((q, ctx) =>
    flagDuplicates(
      ctx,
      q.options.map((o) => o.id),
      (i) => ['options', i, 'id'],
      'option id',
    ),
  );

export const MultipleChoiceHandIn = z
  .strictObject({
    ...base,
    type: z.literal('multiple_choice'),
    questions: z.array(McQuestion).min(1).max(20),
  })
  .superRefine((h, ctx) =>
    flagDuplicates(
      ctx,
      h.questions.map((q) => q.id),
      (i) => ['questions', i, 'id'],
      'question id',
    ),
  );

export const ShortWrittenHandIn = z
  .strictObject({
    ...base,
    type: z.literal('short_written'),
    minWords: z.int().min(0).max(2_000).default(0),
    maxWords: z.int().min(1).max(2_000).default(500),
  })
  .refine((h) => h.minWords <= h.maxWords, {
    path: ['minWords'],
    message: 'minWords must be <= maxWords',
  });

export const LinkHandIn = z.strictObject({
  ...base,
  type: z.literal('link'),
  /** Path the learner's deployed app should serve, shown as a hint (e.g. /health). */
  pathHint: z
    .string()
    .regex(/^\/[\w\-./]{0,199}$/, 'Must start with "/"')
    .optional(),
});

export const GithubRepoHandIn = z.strictObject({
  ...base,
  type: z.literal('github_repo'),
  /** Branch the learner pushes to; the commit is pinned when they click Check. */
  branch: z
    .string()
    .regex(/^(?!-)[\w\-./]{1,100}$/, 'Invalid branch name')
    .default('main'),
  /** Public repositories only for now (locked decision). */
  visibility: z.literal('public').default('public'),
});

/** File kinds a step may accept. The server checks magic bytes, not just the extension. */
export const FILE_KINDS = ['png', 'jpeg', 'pdf', 'txt', 'zip'] as const;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export const FileUploadHandIn = z
  .strictObject({
    ...base,
    type: z.literal('file_upload'),
    accept: z.array(z.enum(FILE_KINDS)).min(1).max(FILE_KINDS.length),
    maxFiles: z.int().min(1).max(10).default(1),
    maxSizeBytes: z
      .int()
      .min(1)
      .max(MAX_UPLOAD_BYTES)
      .default(5 * 1024 * 1024),
  })
  .superRefine((h, ctx) => flagDuplicates(ctx, h.accept, (i) => ['accept', i], 'file kind'));

export const PastedOutputHandIn = z.strictObject({
  ...base,
  type: z.literal('pasted_output'),
  maxChars: z.int().min(1).max(20_000).default(5_000),
});

export const HandInConfig = z.discriminatedUnion('type', [
  MultipleChoiceHandIn,
  ShortWrittenHandIn,
  LinkHandIn,
  GithubRepoHandIn,
  FileUploadHandIn,
  PastedOutputHandIn,
]);
export type HandInConfig = z.infer<typeof HandInConfig>;
export type HandInType = HandInConfig['type'];
export const HAND_IN_TYPES = [
  'multiple_choice',
  'short_written',
  'link',
  'github_repo',
  'file_upload',
  'pasted_output',
] as const satisfies readonly HandInType[];
