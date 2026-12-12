import {
  assertValidLlmRequest,
  LlmError,
  LLMProvider,
  LlmRequest,
  LlmResponse,
  parseStructured,
} from './llm-provider';

/** Rough token estimate (about 4 characters per token), so tests can assert usage accounting. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

/**
 * Test LLMProvider: replies with the last user message, unchanged. With a responseSchema the
 * echoed text must be JSON matching it, so tests can drive structured replies.
 */
export class EchoLlmProvider implements LLMProvider {
  readonly calls: LlmRequest<unknown>[] = [];

  async complete<T = unknown>(req: LlmRequest<T>): Promise<LlmResponse<T>> {
    assertValidLlmRequest(req);
    if (req.abortSignal?.aborted) throw new LlmError('ABORTED', 'Request was aborted');
    this.calls.push(req);

    const lastUser = [...req.messages].reverse().find((m) => m.role === 'user');
    let text = lastUser?.content ?? '';
    if (req.maxTokens !== undefined) text = text.slice(0, req.maxTokens * 4);

    const usage = {
      in: req.messages.reduce((n, m) => n + estimateTokens(m.content), 0),
      out: estimateTokens(text),
    };
    const response: LlmResponse<T> = { text, usage, provider: req.provider, model: req.model };
    if (req.responseSchema) response.parsed = parseStructured(text, req.responseSchema);
    return response;
  }
}
