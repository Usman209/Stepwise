/**
 * Error tracking hook. The default implementation does nothing; plug in Sentry or similar
 * by providing a different class for ERROR_REPORTER. Never send request bodies (may contain PII).
 */
export interface ErrorReporter {
  capture(error: unknown, context: { requestId?: string; path?: string; userId?: string }): void;
}
export const ERROR_REPORTER = Symbol('ERROR_REPORTER');

export class NoopErrorReporter implements ErrorReporter {
  capture(): void {}
}
