import { z } from 'zod';

/*
 * Who decides that a step is passed.
 * - automatic: every check passes.
 * - teacher:   a teacher approves (optionally only after the checks pass).
 * - peers:     N peer approvals. At run time N is capped at min(N, active group members - 1),
 *              and a teacher takes over after `teacherFallbackHours`.
 * - ai_auto:   AI reviewer passes it at or above `minConfidence`. Practice steps only, and off unless
 *              the tenant allows it (checked at run time).
 * - combined:  all of the listed rules must hold (e.g. automatic + teacher).
 */

export const AutomaticRule = z.strictObject({ kind: z.literal('automatic') });

export const TeacherRule = z.strictObject({
  kind: z.literal('teacher'),
  requireChecksFirst: z.boolean().default(true),
});

export const PeersRule = z.strictObject({
  kind: z.literal('peers'),
  requiredApprovals: z.int().min(1).max(2).default(2),
  teacherFallbackHours: z
    .int()
    .min(1)
    .max(24 * 14)
    .default(72),
});

export const AiAutoRule = z.strictObject({
  kind: z.literal('ai_auto'),
  minConfidence: z.number().min(0.5).max(1).default(0.75),
});

const SimpleRule = z.discriminatedUnion('kind', [
  AutomaticRule,
  TeacherRule,
  PeersRule,
  AiAutoRule,
]);

export const CombinedRule = z
  .strictObject({
    kind: z.literal('combined'),
    all: z.array(SimpleRule).min(2).max(4),
  })
  .superRefine((r, ctx) => {
    const kinds = r.all.map((x) => x.kind);
    kinds.forEach((k, i) => {
      if (kinds.indexOf(k) !== i)
        ctx.addIssue({ code: 'custom', path: ['all', i, 'kind'], message: `"${k}" appears twice` });
    });
  });

export const PassRule = z.discriminatedUnion('kind', [
  AutomaticRule,
  TeacherRule,
  PeersRule,
  AiAutoRule,
  CombinedRule,
]);
export type PassRule = z.infer<typeof PassRule>;
export type PassRuleKind = PassRule['kind'];

/** The simple rules a pass rule is made of (a combined rule's parts, or the rule itself). */
export function ruleParts(rule: PassRule) {
  return rule.kind === 'combined' ? rule.all : [rule];
}
