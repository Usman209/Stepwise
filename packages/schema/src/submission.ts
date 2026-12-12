import { z } from 'zod';
import { Id, Key, Sha256, flagDuplicates } from './common';
import { FILE_KINDS, MAX_UPLOAD_BYTES } from './hand-in';

/** Canonical states. Transitions are enforced by the API's submission service (Task 0.5). */
export const SUBMISSION_STATES = [
  'in_progress',
  'submitted',
  'evaluating',
  'passed',
  'changes_requested',
  'failed_checks',
  'under_appeal',
  'overridden',
] as const;
export const SubmissionState = z.enum(SUBMISSION_STATES);
export type SubmissionState = z.infer<typeof SubmissionState>;

const Text = { text: z.string().max(20_000), sha256: Sha256 };
const GitSha = z.string().regex(/^[a-f0-9]{40}$/, 'Expected a 40-character commit SHA');
const GithubName = z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/, 'Invalid GitHub name');

/*
 * What was handed in, frozen at submit time. Reviewers see this, never live state.
 * One item per hand-in, matched by `handInId` and `type`.
 */
export const SnapshotItem = z.discriminatedUnion('type', [
  z.strictObject({
    handInId: Key,
    type: z.literal('multiple_choice'),
    answers: z.array(z.strictObject({ questionId: Key, selected: z.array(Key).max(6) })).max(20),
  }),
  z.strictObject({ handInId: Key, type: z.literal('short_written'), ...Text }),
  z.strictObject({ handInId: Key, type: z.literal('pasted_output'), ...Text }),
  z.strictObject({
    handInId: Key,
    type: z.literal('link'),
    url: z.url({ protocol: /^https?$/ }).max(2_000),
    fetchedAt: z.iso.datetime(),
    result: z.discriminatedUnion('outcome', [
      z.strictObject({
        outcome: z.literal('fetched'),
        status: z.int().min(100).max(599),
        bodySha256: Sha256,
        /** First 2 KB of the body. */
        snippet: z.string().max(2_048),
      }),
      /** Refused by the SSRF-safe client (private address, bad port, ...). */
      z.strictObject({ outcome: z.literal('blocked'), reason: z.string().max(200) }),
      z.strictObject({ outcome: z.literal('error'), message: z.string().max(500) }),
    ]),
  }),
  z.strictObject({
    handInId: Key,
    type: z.literal('github_repo'),
    owner: GithubName,
    repo: GithubName,
    branch: z.string().regex(/^(?!-)[\w\-./]{1,100}$/),
    commitSha: GitSha,
    treeSha: GitSha,
    /** When the commit reached GitHub (push/check-run time), not the author date. */
    pushedAt: z.iso.datetime(),
  }),
  z.strictObject({
    handInId: Key,
    type: z.literal('file_upload'),
    files: z
      .array(
        z.strictObject({
          storageKey: z.string().min(1).max(512),
          fileName: z.string().min(1).max(255),
          kind: z.enum(FILE_KINDS),
          sizeBytes: z.int().min(0).max(MAX_UPLOAD_BYTES),
          sha256: Sha256,
        }),
      )
      .min(1)
      .max(10),
  }),
]);
export type SnapshotItem = z.infer<typeof SnapshotItem>;

export const Snapshot = z
  .strictObject({
    takenAt: z.iso.datetime(),
    items: z.array(SnapshotItem).max(10),
  })
  .superRefine((s, ctx) =>
    flagDuplicates(
      ctx,
      s.items.map((i) => i.handInId),
      (i) => ['items', i, 'handInId'],
      'snapshot item for hand-in',
    ),
  );
export type Snapshot = z.infer<typeof Snapshot>;

export const Submission = z.strictObject({
  id: Id.optional(),
  /** Pinned step version. */
  stepVersionId: Id,
  /** Pinned rubric version, or null when the step has no rubric. */
  rubricVersionId: Id.nullable(),
  snapshot: Snapshot,
  state: SubmissionState,
});
export type Submission = z.infer<typeof Submission>;
