import { HAND_IN_TYPES, StepDefinition, type HandInType } from "@stepwise/schema";

/*
 * The editor edits a plain JSON draft of a StepDefinition. Drafts may be incomplete, so values
 * are read defensively; the shared zod schema decides what is valid (same check as the server).
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Draft = Record<string, unknown>;
export type Path = (string | number)[];

/** Stand-in id for validating a step the server has not created yet. */
const NEW_STEP_ID = "00000000-0000-4000-8000-000000000000";

export const pathKey = (p: Path) => p.join(".");

export function getIn(obj: unknown, path: Path): unknown {
  let cur = obj;
  for (const k of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

/** Immutable set. `undefined` removes an object key (optional fields stay absent, not empty). */
export function setIn<T>(obj: T, path: Path, value: unknown): T {
  if (!path.length) return value as T;
  const [k, ...rest] = path;
  const base: unknown = obj ?? (typeof k === "number" ? [] : {});
  if (Array.isArray(base)) {
    const copy = [...(base as unknown[])];
    copy[k as number] = setIn(copy[k as number], rest, value);
    return copy as T;
  }
  const copy = { ...(base as Record<string, unknown>) };
  const next = setIn(copy[k as string], rest, value);
  if (next === undefined) delete copy[k as string];
  else copy[k as string] = next;
  return copy as T;
}

export const asArray = <T = Draft>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const asObject = (v: unknown): Draft => (v && typeof v === "object" && !Array.isArray(v) ? (v as Draft) : {});

/** Schema problems by dotted path ("" = the whole step). */
export function validate(draft: Draft): Map<string, string[]> {
  const out = new Map<string, string[]>();
  // The server owns the id (assigned when a new step is first saved); don't report it missing.
  const r = StepDefinition.safeParse({ ...draft, id: draft.id ?? NEW_STEP_ID });
  if (!r.success) {
    for (const i of r.error.issues) {
      const k = pathKey(i.path as Path);
      out.set(k, [...(out.get(k) ?? []), i.message]);
    }
  }
  return out;
}

/** A free key (^[a-z][a-z0-9_-]*$) that no sibling uses: base, base-2, base-3, ... */
export function freeKey(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

const KEY_BASE: Record<HandInType, string> = {
  multiple_choice: "quiz",
  short_written: "answer",
  link: "link",
  github_repo: "repo",
  file_upload: "files",
  pasted_output: "output",
};

const emptyText = { en: "" };

/** A new hand-in of `type` with the schema's defaults, keeping `id` and `prompt` when switching type. */
export function newHandIn(type: HandInType, taken: string[], keep?: Draft): Draft {
  const id = (keep?.id as string | undefined) ?? freeKey(KEY_BASE[type], taken);
  const base = { id, type, prompt: keep?.prompt ?? emptyText, required: keep?.required ?? true };
  switch (type) {
    case "multiple_choice":
      return { ...base, questions: [newQuestion([])], shuffleOptions: true, attemptsAllowed: 1 };
    case "short_written":
      return { ...base, minWords: 0, maxWords: 500 };
    case "link":
      return base;
    case "github_repo":
      return { ...base, branch: "main", visibility: "public" };
    case "file_upload":
      return { ...base, accept: ["png", "jpeg", "txt"], maxFiles: 1, maxSizeBytes: 2 * 1024 * 1024 };
    case "pasted_output":
      return { ...base, maxChars: 5000 };
  }
}

export function newQuestion(taken: string[]): Draft {
  return {
    id: nextQuestionId(taken),
    prompt: emptyText,
    options: [
      { id: "a", label: emptyText },
      { id: "b", label: emptyText },
    ],
    multiSelect: false,
  };
}

/** Next free question id: q1, q2, ... */
export function nextQuestionId(taken: string[]): string {
  for (let n = 1; ; n++) if (!taken.includes(`q${n}`)) return `q${n}`;
}

/** Next free option id: a, b, ..., then o7, o8 ... */
export function nextOptionId(taken: string[]): string {
  for (const c of "abcdefghijklmnopqrstuvwxyz") if (!taken.includes(c)) return c;
  return freeKey("o", taken);
}

/** A new automatic check for a hand-in, with the schema's defaults. */
export function newCheck(handIn: Draft): Draft {
  const type = handIn.type as HandInType;
  const base = { type, handInId: handIn.id };
  switch (type) {
    case "multiple_choice":
      return {
        ...base,
        answers: asArray(handIn.questions).map((q) => ({ questionId: q.id, correct: [] })),
        passMark: 1,
      };
    case "short_written":
      return { ...base, minWords: 50 };
    case "link":
      return { ...base, expectStatus: 200 };
    case "github_repo":
      return { ...base, rules: [{ kind: "repo_exists" }], requirePushAfterStepStart: true };
    case "file_upload":
      return { ...base, minFiles: 1 };
    case "pasted_output":
      return { ...base, mustContain: [""], caseSensitive: false };
  }
}

/** A sensible first draft: one written answer, a teacher decides, hints-only AI. */
export function starterDraft(difficulty: string): Draft {
  return {
    type: "graded",
    difficulty,
    title: emptyText,
    instructions: emptyText,
    handIn: [newHandIn("short_written", [])],
    checks: [],
    passRule: { kind: "teacher", requireChecksFirst: true },
    aiMode: "graded_hint",
    hints: [],
    plantedProblems: [],
    maxHints: 3,
    solutionMarkers: [],
  };
}

export { HAND_IN_TYPES };
