import { z } from 'zod';
import { Id, Key, LocalizedMedium, LocalizedShort, LocalizedText, flagDuplicates } from './common';
import { BranchName, GithubRepoRef, NamePattern, RepoFolder } from './github';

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

/** The most questions one quiz serves (fixed plus drawn from the bank). */
export const MAX_QUIZ_QUESTIONS = 20;

/** N questions drawn at random from a question pool, per learner (anti-cheat). */
export const QuizDraw = z.strictObject({
  poolId: Id,
  count: z.int().min(1).max(MAX_QUIZ_QUESTIONS),
});

export const MultipleChoiceHandIn = z
  .strictObject({
    ...base,
    type: z.literal('multiple_choice'),
    /** Fixed questions every learner gets. Their answer key is in the matching check. */
    questions: z.array(McQuestion).max(MAX_QUIZ_QUESTIONS).default([]),
    /** Extra questions drawn from a question bank pool; the bank holds their answer keys. */
    fromBank: QuizDraw.optional(),
    /** Show each question's options in a random order. */
    shuffleOptions: z.boolean().default(false),
    /** How many times a learner may submit the quiz. */
    attemptsAllowed: z.int().min(1).max(10).default(1),
  })
  .superRefine((h, ctx) => {
    flagDuplicates(
      ctx,
      h.questions.map((q) => q.id),
      (i) => ['questions', i, 'id'],
      'question id',
    );
    const total = h.questions.length + (h.fromBank?.count ?? 0);
    if (total < 1)
      ctx.addIssue({
        code: 'custom',
        path: ['questions'],
        message: 'Add a question or draw questions from the bank',
      });
    if (total > MAX_QUIZ_QUESTIONS)
      ctx.addIssue({
        code: 'custom',
        path: ['fromBank', 'count'],
        message: `At most ${MAX_QUIZ_QUESTIONS} questions in total`,
      });
  });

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
  branch: BranchName.default('main'),
  /** Public repositories only for now (locked decision). */
  visibility: z.literal('public').default('public'),
  /** Optional starter: learners create their repository from this template ("owner/name"). */
  templateRepo: GithubRepoRef.optional(),
  /** Optional rule for the repository's name, with "*" wildcards (e.g. "stepwise-*"); case-insensitive like GitHub. */
  repoNamePattern: NamePattern.optional(),
  /** Optional folder the project lives in; every file a check names is inside it. */
  folder: RepoFolder.optional(),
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
