import { parseStep, type CheckConfig, type Snapshot } from '@stepwise/schema';
import { AlwaysPassCheckEngine } from './always-pass.check-engine';
import type { CheckContext } from './check-engine';

const snapshot: Snapshot = {
  takenAt: '2026-12-12T10:00:00.000Z',
  items: [
    {
      handInId: 'output',
      type: 'pasted_output',
      text: 'Hello from Docker!',
      sha256: 'a'.repeat(64),
    },
  ],
};
const config = {
  handInId: 'output',
  type: 'pasted_output',
  mustContain: ['Hello from Docker!'],
  caseSensitive: false,
} satisfies CheckConfig;

describe('AlwaysPassCheckEngine', () => {
  const ctx: CheckContext = {
    submissionSnapshot: snapshot,
    stepConfig: config,
    tenantConfig: { tenantId: null, aiAutoPassAllowed: false },
  };

  it('passes with evidence about the targeted hand-in', async () => {
    const engine = new AlwaysPassCheckEngine();
    expect(engine.kind).toBe('fake');
    await expect(engine.run(ctx)).resolves.toEqual({
      status: 'pass',
      evidence: { engine: 'always-pass', handInId: 'output', handedIn: true },
      message: 'Passed (test engine).',
    });
    expect(engine.runs).toHaveLength(1);
  });

  it('is deterministic (safe to retry) and reports a missing hand-in', async () => {
    const engine = new AlwaysPassCheckEngine('pasted_output');
    const missing = { ...ctx, submissionSnapshot: { ...snapshot, items: [] } };
    const [a, b] = [await engine.run(missing), await engine.run(missing)];
    expect(a).toEqual(b);
    expect(a.evidence.handedIn).toBe(false);
  });

  it('accepts configs straight from a parsed step definition', async () => {
    const step = parseStep({
      id: '01938a00-0000-7000-8000-00000000b001',
      type: 'practice',
      difficulty: 'beginner',
      title: { en: 'Run a container' },
      instructions: { en: 'Run hello-world and paste the output.' },
      handIn: [{ id: 'output', type: 'pasted_output', prompt: { en: 'Paste it.' } }],
      checks: [config],
      passRule: { kind: 'automatic' },
      aiMode: 'practice_full',
    });
    const result = await new AlwaysPassCheckEngine().run({ ...ctx, stepConfig: step.checks[0] });
    expect(result.status).toBe('pass');
  });
});
