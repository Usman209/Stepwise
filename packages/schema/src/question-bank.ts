import { z } from 'zod';
import { Key, LocalizedMedium, LocalizedShort, flagDuplicates } from './common';
import { McOption } from './hand-in';

/*
 * Question bank: reusable quiz questions, kept in pools that belong to one tenant (or to the
 * platform). A quiz hand-in can draw N random questions from a pool (`fromBank`), so learners
 * sitting the same step do not all see the same questions.
 *
 * Teacher-only: a bank question carries its own answer key. Learners only ever see the
 * question and options of the questions they were served.
 */

export const QuestionPoolTitle = LocalizedShort;

export const BankQuestion = z
  .strictObject({
    prompt: LocalizedMedium,
    options: z.array(McOption).min(2).max(6),
    /** Learner may pick more than one option. */
    multiSelect: z.boolean().default(false),
    correct: z.array(Key).min(1).max(6),
    /** Shown after the learner answers. */
    explanation: LocalizedMedium.optional(),
  })
  .superRefine((q, ctx) => {
    flagDuplicates(
      ctx,
      q.options.map((o) => o.id),
      (i) => ['options', i, 'id'],
      'option id',
    );
    flagDuplicates(ctx, q.correct, (i) => ['correct', i], 'correct option');
    const options = new Set(q.options.map((o) => o.id));
    q.correct.forEach((c, i) => {
      if (!options.has(c))
        ctx.addIssue({ code: 'custom', path: ['correct', i], message: `No option "${c}"` });
    });
    if (!q.multiSelect && q.correct.length !== 1)
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: 'A single-choice question needs exactly one correct option',
      });
  });
export type BankQuestion = z.infer<typeof BankQuestion>;
