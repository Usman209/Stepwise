import { LinkCheck } from './check';
import { LINK_BODY_LIMIT, evaluateLinkCheck, readJsonPath } from './link-check';

const check = (extra: Record<string, unknown> = {}) =>
  LinkCheck.parse({ type: 'link', handInId: 'app', ...extra });
const ok = { status: 200, body: '{"status":"ok","data":{"items":[{"id":7}]}}', elapsedMs: 120 };
const passed = (c: ReturnType<typeof check>, r = ok) =>
  Object.fromEntries(evaluateLinkCheck(c, r).map((x) => [x.criterion, x.passed]));

describe('LinkCheck schema (7a.5)', () => {
  it('accepts a JSON field and a response-time budget', () => {
    expect(
      check({ jsonField: { path: 'data.items.0.id', equals: 7 }, maxResponseMs: 500 }),
    ).toMatchObject({ expectStatus: 200, jsonField: { equals: 7 }, maxResponseMs: 500 });
  });
  it.each(['', '.status', 'status.', 'a..b', 'data[0]', '0.id', 'a b'])(
    'rejects JSON path %j',
    (path) => {
      expect(
        LinkCheck.safeParse({ type: 'link', handInId: 'app', jsonField: { path, equals: 1 } })
          .success,
      ).toBe(false);
    },
  );
  it.each([{ a: 1 }, [1], undefined])('rejects a non-scalar expected value %j', (equals) => {
    expect(
      LinkCheck.safeParse({ type: 'link', handInId: 'app', jsonField: { path: 'a', equals } })
        .success,
    ).toBe(false);
  });
  it.each([50, 30_001, 1.5])('rejects a response budget of %p ms', (ms) => {
    expect(LinkCheck.safeParse({ type: 'link', handInId: 'app', maxResponseMs: ms }).success).toBe(
      false,
    );
  });
});

describe('evaluateLinkCheck', () => {
  it('checks only the status when nothing else is set', () => {
    expect(evaluateLinkCheck(check(), ok)).toEqual([
      { criterion: 'status', passed: true, expected: '200', actual: '200' },
    ]);
    expect(passed(check({ expectStatus: 201 }))).toEqual({ status: false });
  });

  it('text-contains looks at the first 64 KB only', () => {
    expect(passed(check({ bodyContains: '"ok"' }))).toMatchObject({ body_contains: true });
    const late = { ...ok, body: 'x'.repeat(LINK_BODY_LIMIT) + 'needle' };
    expect(passed(check({ bodyContains: 'needle' }), late)).toMatchObject({ body_contains: false });
  });

  it('JSON field: strict equality, missing is not null, non-JSON fails', () => {
    const field = (path: string, equals: unknown) => passed(check({ jsonField: { path, equals } }));
    expect(field('status', 'ok').json_field).toBe(true);
    expect(field('data.items.0.id', 7).json_field).toBe(true);
    expect(field('data.items.0.id', '7').json_field).toBe(false);
    expect(field('data.missing', null).json_field).toBe(false);
    const html = { ...ok, body: '<html>' };
    const r = evaluateLinkCheck(check({ jsonField: { path: 'status', equals: 'ok' } }), html);
    expect(r[1]).toEqual({
      criterion: 'json_field',
      passed: false,
      expected: 'status = "ok"',
      actual: 'not JSON',
    });
  });

  it('response-time budget is inclusive', () => {
    expect(passed(check({ maxResponseMs: 120 })).response_time).toBe(true);
    expect(passed(check({ maxResponseMs: 119 })).response_time).toBe(false);
  });

  it('readJsonPath does not walk into prototypes', () => {
    expect(readJsonPath({}, 'constructor')).toBeUndefined();
    expect(readJsonPath({ a: [1, 2] }, 'a.length')).toBeUndefined();
    expect(readJsonPath({ a: [1, 2] }, 'a.1')).toBe(2);
  });
});
