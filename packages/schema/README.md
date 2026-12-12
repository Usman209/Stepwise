# @stepwise/schema

Zod schemas shared by the API and the web app. Every stored step, rubric and submission goes
through these parsers, so Studio and the API agree on one shape.

```ts
import { parseStep, parseRubric, parseSubmission, StepValidationError } from '@stepwise/schema';

try {
  const step = parseStep(input); // defaults applied
} catch (e) {
  if (e instanceof StepValidationError) e.issues; // [{ path: 'checks.0.handInId', code, message }]
}
```

## Model

- **StepDefinition:** `type` (`practice` | `graded` | `no_ai_test`), `difficulty`, `title`, `instructions`,
  `handIn[]`, `checks[]`, `passRule`, optional `rubricId`, and `aiMode` (`practice_full` | `graded_hint` | `disabled`).
  It also carries the existing teaching fields: hints, planted problems, "why", tool level and teacher-only `solutionMarkers`.
- **HandInConfig** (what the learner hands in; learner-visible, so never answers): `multiple_choice`,
  `short_written`, `link`, `github_repo`, `file_upload`, `pasted_output`.
- **CheckConfig** (automatic rule; teacher-only): same six types, each targeting a hand-in by `handInId`.
  Answer keys and expected output live here.
- **PassRule:** `automatic` | `teacher` | `peers` (`requiredApprovals` 1-2, teacher fallback after 72 h) |
  `ai_auto` | `combined` (all of 2-4 simple rules).
- **Rubric:** criteria with `id`, `label`, `maxPoints`, `guidance`. One model for teacher, peer and AI scoring.
- **Submission:** pins `stepVersionId` and `rubricVersionId` (null without a rubric), holds the frozen `snapshot` and `state`.

## Rules enforced on a step

- Each check targets an existing hand-in of the same type; multiple-choice answer keys cover every question
  and name real options (single-choice questions have exactly one answer).
- `automatic` alone: every required hand-in has a check.
- `ai_auto`: practice steps only, with `aiMode: practice_full` and a rubric.
- `peers` needs a rubric.
- Graded steps: AI hints only or no AI.
- `no_ai_test`: AI disabled, a teacher in the pass rule, and a time limit.
- Unknown fields are rejected everywhere (no silent extras).

Fixtures for one step per difficulty tier are in `src/fixtures/steps.ts`.
