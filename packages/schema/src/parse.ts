import type { z } from 'zod';
import { StepDefinition } from './step';
import { Rubric } from './rubric';
import { Submission } from './submission';
import {
  RubricValidationError,
  SchemaIssue,
  StepValidationError,
  SubmissionValidationError,
  toIssues,
} from './errors';

function parseWith<T extends z.ZodType>(
  schema: T,
  input: unknown,
  fail: (issues: SchemaIssue[]) => Error,
): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw fail(toIssues(result.error));
  return result.data;
}

/** Validates a step definition and applies defaults. Throws StepValidationError. */
export function parseStep(input: unknown): StepDefinition {
  return parseWith(StepDefinition, input, (issues) => new StepValidationError(issues));
}

/** Throws RubricValidationError. */
export function parseRubric(input: unknown): Rubric {
  return parseWith(Rubric, input, (issues) => new RubricValidationError(issues));
}

/** Throws SubmissionValidationError. */
export function parseSubmission(input: unknown): Submission {
  return parseWith(Submission, input, (issues) => new SubmissionValidationError(issues));
}
