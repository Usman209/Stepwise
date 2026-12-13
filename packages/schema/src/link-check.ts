import type { LinkCheck } from './check';

/*
 * Pure evaluation of a link check against one response that was already fetched (the fetch
 * itself, through the SSRF-safe client, is the checker's job). Shared by the automatic check
 * and the studio's dry-run preview so both judge a response the same way.
 */

/** Only the start of the body is examined. */
export const LINK_BODY_LIMIT = 64 * 1024;

export interface LinkResponse {
  status: number;
  body: string;
  elapsedMs: number;
}

export type LinkCriterion = 'status' | 'body_contains' | 'json_field' | 'response_time';

export interface LinkCriterionResult {
  criterion: LinkCriterion;
  passed: boolean;
  /** Human-readable expected and actual values (for feedback; never the whole body). */
  expected: string;
  actual: string;
}

/** Reads a dot path ("data.items.0.id") from parsed JSON; `undefined` when it does not exist. */
export function readJsonPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const seg of path.split('.')) {
    if (Array.isArray(cur) && /^\d+$/.test(seg)) cur = cur[Number(seg)];
    else if (cur && typeof cur === 'object' && !Array.isArray(cur) && Object.hasOwn(cur, seg))
      cur = (cur as Record<string, unknown>)[seg];
    else return undefined;
  }
  return cur;
}

const show = (v: unknown) => (v === undefined ? '(missing)' : clip(JSON.stringify(v)));
const clip = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);

/** One result per configured criterion, in a fixed order. The check passes when all pass. */
export function evaluateLinkCheck(check: LinkCheck, res: LinkResponse): LinkCriterionResult[] {
  const body = res.body.slice(0, LINK_BODY_LIMIT);
  const out: LinkCriterionResult[] = [
    {
      criterion: 'status',
      passed: res.status === check.expectStatus,
      expected: String(check.expectStatus),
      actual: String(res.status),
    },
  ];
  if (check.bodyContains !== undefined) {
    const found = body.includes(check.bodyContains);
    out.push({
      criterion: 'body_contains',
      passed: found,
      expected: clip(check.bodyContains),
      actual: found ? 'found' : 'not found',
    });
  }
  if (check.jsonField) {
    let parsed: unknown;
    let isJson = true;
    try {
      parsed = JSON.parse(body);
    } catch {
      isJson = false;
    }
    const actual = isJson ? readJsonPath(parsed, check.jsonField.path) : undefined;
    out.push({
      criterion: 'json_field',
      // Strict: "200" is not 200, and a missing field never equals null.
      passed: isJson && actual !== undefined && Object.is(actual, check.jsonField.equals),
      expected: `${check.jsonField.path} = ${show(check.jsonField.equals)}`,
      actual: isJson ? `${check.jsonField.path} = ${show(actual)}` : 'not JSON',
    });
  }
  if (check.maxResponseMs !== undefined) {
    out.push({
      criterion: 'response_time',
      passed: res.elapsedMs <= check.maxResponseMs,
      expected: `<= ${check.maxResponseMs} ms`,
      actual: `${Math.round(res.elapsedMs)} ms`,
    });
  }
  return out;
}
