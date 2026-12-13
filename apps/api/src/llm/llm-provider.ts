import type { ZodType } from 'zod';

/*
 * One interface for every model the learner AI assistant and AI reviewer use (Phase 7.5):
 * managed (institution key), BYOK (learner key) or local (Ollama/vLLM). Implementations hold their
 * own credentials; keys never reach callers, prompts or logs. EchoLlmProvider is for tests.
 */

export const LLM_PROVIDERS = ['openai', 'anthropic', 'google', 'local'] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmRequest<T = unknown> {
  provider: LlmProviderName;
  model: string;
  messages: LlmMessage[];
  /** When set, the reply must be JSON matching this schema; it is returned as `parsed`. */
  responseSchema?: ZodType<T>;
  maxTokens?: number;
  /** Ignored by models that do not accept it. */
  temperature?: number;
  abortSignal?: AbortSignal;
}

export interface LlmResponse<T = unknown> {
  text: string;
  parsed?: T;
  usage: { in: number; out: number };
  provider: LlmProviderName;
  model: string;
}

export interface LLMProvider {
  complete<T = unknown>(req: LlmRequest<T>): Promise<LlmResponse<T>>;
}

/** Nest injection token. */
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');

export type LlmErrorCode = 'ABORTED' | 'INVALID_REQUEST' | 'SCHEMA_MISMATCH';

export class LlmError extends Error {
  constructor(
    readonly code: LlmErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/** Shared request checks for every implementation. */
export function assertValidLlmRequest(req: LlmRequest<unknown>): void {
  if (!(LLM_PROVIDERS as readonly string[]).includes(req.provider)) {
    throw new LlmError('INVALID_REQUEST', `Unknown provider "${String(req.provider)}"`);
  }
  if (!req.model.trim()) throw new LlmError('INVALID_REQUEST', 'model is required');
  if (!req.messages.length) throw new LlmError('INVALID_REQUEST', 'messages must not be empty');
  if (req.maxTokens !== undefined && (!Number.isInteger(req.maxTokens) || req.maxTokens < 1)) {
    throw new LlmError('INVALID_REQUEST', 'maxTokens must be a positive integer');
  }
}

/** Parses a JSON reply against the request's schema, or throws SCHEMA_MISMATCH. */
export function parseStructured<T>(text: string, schema: ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LlmError('SCHEMA_MISMATCH', 'Reply is not valid JSON');
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const where = result.error.issues.map((i) => i.path.join('.') || '(root)').join(', ');
    throw new LlmError('SCHEMA_MISMATCH', `Reply does not match the schema at: ${where}`);
  }
  return result.data;
}
