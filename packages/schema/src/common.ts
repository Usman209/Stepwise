import { z } from 'zod';

/** Bumped when a stored definition's shape changes in a way old readers cannot handle. */
export const SCHEMA_VERSION = 1 as const;

/** UUID (any version) as stored by the API. */
export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

/** Short, stable key inside one definition (hand-in ids, question ids, criterion ids). */
export const Key = z
  .string()
  .regex(
    /^[a-z][a-z0-9_-]{0,39}$/,
    'Use 1-40 lowercase letters, digits, "-" or "_", starting with a letter',
  );
export type Key = z.infer<typeof Key>;

/** Lowercase hex SHA-256. */
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/, 'Expected a lowercase hex SHA-256');

/** Text in both supported languages; Urdu is optional until translated. */
function localized(max: number) {
  return z.strictObject({
    en: z.string().trim().min(1).max(max),
    ur: z.string().trim().min(1).max(max).optional(),
  });
}
export const LocalizedShort = localized(200);
export const LocalizedMedium = localized(2_000);
export const LocalizedText = localized(20_000);
export type LocalizedText = z.infer<typeof LocalizedText>;

/** Adds an issue for every value that appears more than once in `values`. */
export function flagDuplicates(
  ctx: z.RefinementCtx,
  values: readonly string[],
  pathOf: (index: number) => PropertyKey[],
  what: string,
) {
  const seen = new Set<string>();
  values.forEach((v, i) => {
    if (seen.has(v))
      ctx.addIssue({ code: 'custom', path: pathOf(i), message: `Duplicate ${what} "${v}"` });
    seen.add(v);
  });
}
