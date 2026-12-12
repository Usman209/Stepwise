/**
 * Provider-neutral AI interface. Implementations: Anthropic (real), Fake (tests/dev).
 * Rules for callers: never put credentials, emails or other personal data in prompts;
 * learner/teacher text goes in the user message, wrapped and labelled as data.
 */

export type AiEffort = 'low' | 'medium' | 'high';

export interface AiJsonRequest {
  /** What this call is for, e.g. "authoring.track_draft". Logged; used by the fake provider. */
  purpose: string;
  model: string;
  system: string;
  user: string;
  /** JSON Schema the response must follow (structured output). */
  schema: Record<string, unknown>;
  maxTokens: number;
  effort: AiEffort;
  timeoutMs: number;
  /** Local context for logging/fakes. Never sent to the model. */
  meta?: Record<string, unknown>;
}

export interface AiJsonResult {
  json: unknown;
  /** The model that actually answered (may differ from the request if a fallback served it). */
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export interface AiProvider {
  readonly name: string;
  generateJson(req: AiJsonRequest): Promise<AiJsonResult>;
}

export type AiErrorKind = 'unavailable' | 'refused' | 'truncated' | 'invalid_output';

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
