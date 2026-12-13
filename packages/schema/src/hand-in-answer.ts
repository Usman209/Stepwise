import { z } from 'zod';
import { Key, flagDuplicates } from './common';

/*
 * What the learner sends when handing in, before the server freezes it into a Snapshot.
 * Raw and untrusted: the API checks it against the step's hand-ins and resolves everything
 * external (commit SHAs, file hashes) itself. Shared so the web app can build the same shape.
 */

export const HandInAnswer = z.discriminatedUnion('type', [
  z.strictObject({
    handInId: Key,
    type: z.literal('multiple_choice'),
    answers: z
      .array(z.strictObject({ questionId: Key, selected: z.array(Key).min(1).max(6) }))
      .max(20),
  }),
  z.strictObject({ handInId: Key, type: z.literal('short_written'), text: z.string().max(20_000) }),
  z.strictObject({ handInId: Key, type: z.literal('pasted_output'), text: z.string().max(20_000) }),
  z.strictObject({ handInId: Key, type: z.literal('link'), url: z.string().max(2_000) }),
  z.strictObject({ handInId: Key, type: z.literal('github_repo'), repoUrl: z.string().max(300) }),
  z.strictObject({
    handInId: Key,
    type: z.literal('file_upload'),
    /** Objects the learner already uploaded through a signed URL. */
    files: z
      .array(
        z.strictObject({
          storageKey: z.string().min(1).max(512),
          fileName: z.string().min(1).max(255),
        }),
      )
      .min(1)
      .max(10),
  }),
]);
export type HandInAnswer = z.infer<typeof HandInAnswer>;

export const HandInAnswers = z
  .array(HandInAnswer)
  .max(10)
  .superRefine((a, ctx) =>
    flagDuplicates(
      ctx,
      a.map((x) => x.handInId),
      (i) => [i, 'handInId'],
      'answer for hand-in',
    ),
  );
export type HandInAnswers = z.infer<typeof HandInAnswers>;
