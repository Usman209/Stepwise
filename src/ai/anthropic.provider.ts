import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { AiError, AiJsonRequest, AiJsonResult, AiProvider } from './ai-provider';

/**
 * Claude via the official SDK. Credentials are resolved by the SDK (ANTHROPIC_API_KEY or an
 * `ant auth login` profile) and never handled by our code.
 *
 * - Structured output (`output_config.format: json_schema`) for machine-readable drafts.
 * - Streaming + finalMessage(): long drafts don't hit HTTP timeouts.
 * - Server-side refusal fallbacks enabled: a declined request is retried on a fallback model
 *   in the same call; a final `refusal` means the whole chain declined.
 * - The SDK retries transient errors (maxRetries), so no retry loop here.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic';
  private readonly logger = new Logger(AnthropicProvider.name);
  private readonly client = new Anthropic({ maxRetries: 2 });

  async generateJson(req: AiJsonRequest): Promise<AiJsonResult> {
    let message: Anthropic.Beta.BetaMessage;
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: req.model,
          max_tokens: req.maxTokens,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: req.system,
          messages: [{ role: 'user', content: req.user }],
          output_config: {
            effort: req.effort,
            format: { type: 'json_schema', schema: req.schema },
          },
        },
        { timeout: req.timeoutMs },
      );
      message = await stream.finalMessage();
    } catch (err) {
      if (err instanceof Anthropic.APIError) {
        const raw: unknown = err.status;
        const status = typeof raw === 'number' ? raw : undefined;
        // Log status and request id only; never the prompt.
        this.logger.warn(
          { status, requestId: err.requestID, purpose: req.purpose },
          'Anthropic API error',
        );
        throw new AiError('unavailable', 'AI provider error', status);
      }
      throw new AiError('unavailable', err instanceof Error ? err.message : 'AI provider error');
    }

    if (message.stop_reason === 'refusal')
      throw new AiError('refused', 'The model declined this request');
    if (message.stop_reason === 'max_tokens')
      throw new AiError('truncated', 'Output hit max_tokens');

    const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiError('invalid_output', 'Model output was not valid JSON');
    }
    return {
      json,
      model: message.model,
      usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
    };
  }
}
