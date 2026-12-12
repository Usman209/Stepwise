import type { z } from 'zod';

export interface SchemaIssue {
  /** Dotted path to the field, e.g. "handIn.0.questions.1.options". Empty for the root. */
  path: string;
  code: string;
  message: string;
}

export type SchemaEntity = 'step' | 'rubric' | 'submission';

/** Thrown by the parse helpers. `issues` lists every problem with its field path. */
export class SchemaValidationError extends Error {
  constructor(
    readonly entity: SchemaEntity,
    readonly issues: SchemaIssue[],
  ) {
    const head = issues
      .slice(0, 3)
      .map((i) => `${i.path || '(root)'}: ${i.message}`)
      .join('; ');
    const more = issues.length > 3 ? ` (+${issues.length - 3} more)` : '';
    super(`Invalid ${entity}: ${head}${more}`);
    this.name = new.target.name;
  }
}

export class StepValidationError extends SchemaValidationError {
  constructor(issues: SchemaIssue[]) {
    super('step', issues);
  }
}
export class RubricValidationError extends SchemaValidationError {
  constructor(issues: SchemaIssue[]) {
    super('rubric', issues);
  }
}
export class SubmissionValidationError extends SchemaValidationError {
  constructor(issues: SchemaIssue[]) {
    super('submission', issues);
  }
}

export function toIssues(error: z.ZodError): SchemaIssue[] {
  return error.issues.map((i) => ({
    path: i.path.map(String).join('.'),
    code: i.code,
    message: i.message,
  }));
}
