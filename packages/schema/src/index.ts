import { z } from 'zod';

/**
 * Shared schema package. Step, rubric and submission definitions land here in Task 0.2.
 * For now it exports the common building blocks they will use.
 */

/** Bumped when a stored definition's shape changes in a way old readers cannot handle. */
export const SCHEMA_VERSION = 1 as const;

/** UUID (any version) as stored by the API. */
export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

/** Text shown to learners in both supported languages; Urdu is optional until translated. */
export const LocalizedText = z
  .object({
    en: z.string().trim().min(1).max(20_000),
    ur: z.string().trim().min(1).max(20_000).optional(),
  })
  .strict();
export type LocalizedText = z.infer<typeof LocalizedText>;
