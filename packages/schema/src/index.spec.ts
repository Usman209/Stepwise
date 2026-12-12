import { Id, LocalizedText, SCHEMA_VERSION } from './index';

describe('@stepwise/schema building blocks', () => {
  it('exposes a schema version', () => {
    expect(SCHEMA_VERSION).toBe(1);
  });

  it('accepts English with optional Urdu and rejects unknown keys', () => {
    expect(LocalizedText.parse({ en: 'Deploy your app' })).toEqual({ en: 'Deploy your app' });
    expect(LocalizedText.safeParse({ en: 'Hi', ur: 'سلام' }).success).toBe(true);
    expect(LocalizedText.safeParse({ en: '  ' }).success).toBe(false);
    expect(LocalizedText.safeParse({ en: 'Hi', fr: 'Salut' }).success).toBe(false);
  });

  it('validates ids', () => {
    expect(Id.safeParse('01938a00-0000-7000-8000-00000000d001').success).toBe(true);
    expect(Id.safeParse('not-an-id').success).toBe(false);
  });
});
