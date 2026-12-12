/*
 * Deterministic guardrails around the AI mentor. The model is never trusted on its own:
 *  - learner text is scrubbed of secrets and personal data before it reaches a prompt;
 *  - mentor output is rejected if it gives the answer away (teacher solution markers,
 *    long code blocks, full step-by-step walkthroughs), and the caller falls back to the
 *    authored hint.
 */

export const MAX_LEARNER_INPUT = 1000;

const SECRET_PATTERNS: [RegExp, string][] = [
  // Provider keys and tokens (prefix-based, so they're caught anywhere in the text).
  [/\bsk-[A-Za-z0-9_-]{16,}/g, '[key]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '[token]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[key]'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/g, '[token]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[token]'], // JWT
  [/\b(Bearer|token)\s+[A-Za-z0-9._~+/=-]{16,}/gi, '$1 [token]'],
  // key=value / key: value style secrets, e.g. DB_PASSWORD=..., "apiKey": "..."
  [
    /\b([A-Za-z_]*(?:password|passwd|secret|api[_-]?key|token)[A-Za-z_]*)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi,
    '$1$2[redacted]',
  ],
  // Credentials inside connection strings: scheme://user:pass@host
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+):[^\s@/]+@/gi, '$1:[redacted]@'],
];

const PII_PATTERNS: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  // Pakistani CNIC (12345-1234567-1)
  [/\b\d{5}-\d{7}-\d\b/g, '[id]'],
  // Phone numbers: +92 / 03xx mobiles and other long digit runs with separators.
  [/(?:\+|00)\d[\d\s-]{8,14}\d/g, '[phone]'],
  [/\b0\d{3}[\s-]?\d{7}\b/g, '[phone]'],
];

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Cleans learner text before it is put into a prompt or stored next to AI output. */
export function sanitizeLearnerText(raw: string, max = MAX_LEARNER_INPUT): string {
  let s = raw.replace(CONTROL_CHARS, '').normalize('NFC');
  for (const [re, rep] of SECRET_PATTERNS) s = s.replace(re, rep);
  for (const [re, rep] of PII_PATTERNS) s = s.replace(re, rep);
  s = s.trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

/** Wraps learner text so the model treats it as data, and strips attempts to close the tag. */
export function wrapLearnerInput(text: string): string {
  return `<learner_input>\n${text.replace(/<\/?learner_input>/gi, '')}\n</learner_input>`;
}

export type GuardReason = 'solution_marker' | 'code_block' | 'step_by_step' | 'too_long' | 'empty';

export interface GuardOptions {
  solutionMarkers: string[];
  maxWords: number;
  maxCodeLines: number;
  maxNumberedSteps: number;
}

export const HINT_GUARD: Omit<GuardOptions, 'solutionMarkers'> = {
  maxWords: 160,
  maxCodeLines: 3,
  maxNumberedSteps: 4,
};

/** Lower-case, collapse whitespace and drop quotes, so trivial reformatting can't hide a marker. */
const norm = (s: string) => s.toLowerCase().replace(/[`'"]/g, '').replace(/\s+/g, ' ').trim();

/** Returns why the mentor text must not be shown, or null if it passes. */
export function guardMentorOutput(text: string, o: GuardOptions): GuardReason | null {
  if (!text.trim()) return 'empty';
  const flat = norm(text);
  if (o.solutionMarkers.some((m) => norm(m).length >= 2 && flat.includes(norm(m)))) {
    return 'solution_marker';
  }
  const fences = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)];
  const codeLines = fences.reduce((n, f) => n + f[1].split('\n').filter((l) => l.trim()).length, 0);
  if (codeLines > o.maxCodeLines) return 'code_block';
  const numbered = text.split('\n').filter((l) => /^\s*(\d+[.)]|step \d+)/i.test(l)).length;
  if (numbered > o.maxNumberedSteps) return 'step_by_step';
  if (text.split(/\s+/).filter(Boolean).length > o.maxWords) return 'too_long';
  return null;
}
