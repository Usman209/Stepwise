import { z } from 'zod';
import { Id, Key, LocalizedMedium, LocalizedShort, flagDuplicates } from './common';

/** One scoring model, used the same way by teachers, peers and (later) the AI reviewer. */
export const RubricCriterion = z.strictObject({
  id: Key,
  label: LocalizedShort,
  maxPoints: z.int().min(1).max(100),
  /** What full marks look like; shown to every reviewer. */
  guidance: LocalizedMedium,
});

export const Rubric = z
  .strictObject({
    id: Id,
    title: LocalizedShort,
    criteria: z.array(RubricCriterion).min(1).max(20),
  })
  .superRefine((r, ctx) =>
    flagDuplicates(
      ctx,
      r.criteria.map((c) => c.id),
      (i) => ['criteria', i, 'id'],
      'criterion id',
    ),
  );
export type Rubric = z.infer<typeof Rubric>;
export type RubricInput = z.input<typeof Rubric>;

export function rubricMaxPoints(rubric: Rubric): number {
  return rubric.criteria.reduce((sum, c) => sum + c.maxPoints, 0);
}
