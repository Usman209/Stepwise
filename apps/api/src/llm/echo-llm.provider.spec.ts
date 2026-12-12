import { z } from 'zod';
import { EchoLlmProvider } from './echo-llm.provider';
import { LlmError } from './llm-provider';

const base = { provider: 'anthropic' as const, model: 'test-model' };

describe('EchoLlmProvider', () => {
  const llm = new EchoLlmProvider();

  it('echoes the last user message with usage, provider and model', async () => {
    const res = await llm.complete({
      ...base,
      messages: [
        { role: 'system', content: 'You are a mentor.' },
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'ok' },
        { role: 'user', content: 'Why does my container exit?' },
      ],
    });
    expect(res).toEqual({
      text: 'Why does my container exit?',
      usage: { in: 5 + 2 + 1 + 7, out: 7 },
      provider: 'anthropic',
      model: 'test-model',
    });
    expect(res.parsed).toBeUndefined();
  });

  it('returns parsed output when the reply matches the response schema', async () => {
    const schema = z.object({ score: z.number().int().min(0).max(4), reason: z.string() });
    const res = await llm.complete({
      ...base,
      responseSchema: schema,
      messages: [{ role: 'user', content: '{"score":3,"reason":"clear"}' }],
    });
    expect(res.parsed).toEqual({ score: 3, reason: 'clear' });
  });

  it.each([
    ['not JSON', 'score: 3'],
    ['wrong shape', '{"score":9,"reason":"x"}'],
  ])('throws SCHEMA_MISMATCH for %s', async (_n, content) => {
    const schema = z.object({ score: z.number().max(4), reason: z.string() });
    await expect(
      llm.complete({ ...base, responseSchema: schema, messages: [{ role: 'user', content }] }),
    ).rejects.toMatchObject({
      code: 'SCHEMA_MISMATCH',
    });
  });

  it('honours an aborted signal and maxTokens', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      llm.complete({
        ...base,
        abortSignal: ctrl.signal,
        messages: [{ role: 'user', content: 'x' }],
      }),
    ).rejects.toMatchObject({
      code: 'ABORTED',
    });
    const res = await llm.complete({
      ...base,
      maxTokens: 1,
      messages: [{ role: 'user', content: 'abcdefgh' }],
    });
    expect(res.text).toBe('abcd');
  });

  it('rejects invalid requests', async () => {
    await expect(llm.complete({ ...base, messages: [] })).rejects.toThrow(LlmError);
    await expect(
      llm.complete({ ...base, model: ' ', messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      llm.complete({
        ...base,
        provider: 'other' as 'local',
        messages: [{ role: 'user', content: 'x' }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });
});
