"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import {
  AI_MODES,
  CHECK_TYPES,
  TOOL_LEVELS,
  type AiMode,
  type CheckType,
  type Hint,
  type LText,
  type PlantedProblem,
  type StaffStep,
  type ToolLevel,
  type ToolNotes,
} from "@/lib/types";
import { useApp } from "./app-provider";
import { ErrorBox, Field, LTextInput, cleanLText, useAction } from "./ui";

/** Starting point per check type; the API validates the final shape. */
export const CHECK_TEMPLATES: Record<CheckType, Record<string, unknown>> = {
  quiz: {
    questions: [{ prompt: { en: "Question?" }, options: [{ en: "A" }, { en: "B" }], correct: [0] }],
    passMark: 0.7,
  },
  url: { expectStatus: 200, expectBodyContains: '"status":"ok"', pathHint: "/health" },
  github: { rules: [{ kind: "file_exists", path: "README.md" }] },
  evidence: {
    reviewer: "teacher",
    prompt: { en: "Upload a screenshot and explain what you changed." },
    rubric: [{ en: "Shows the working result" }],
    acceptsFile: true,
  },
  no_ai_test: { assessmentKey: "my-assessment", timeLimitMinutes: 45 },
};

const empty: LText = { en: "" };

interface FormState {
  title: LText;
  task: LText;
  why: LText;
  plantedProblems: PlantedProblem[];
  hints: Hint[];
  maxHints: number;
  toolLevel: ToolLevel;
  toolNotes: {
    freeAlternative: LText;
    paidEquivalent: LText;
    safetyRules: string;
    noCardOption: LText;
    walkthroughUrl: string;
  };
  aiMode: AiMode | "";
  checkType: CheckType;
  checkConfig: string;
  solutionMarkers: string;
  estimatedMinutes: string;
}

function fromStep(s?: StaffStep): FormState {
  const n: ToolNotes = s?.toolNotes ?? {};
  return {
    title: s?.title ?? empty,
    task: s?.task ?? empty,
    why: s?.why ?? empty,
    plantedProblems: s?.plantedProblems ?? [],
    hints: s?.hints?.length
      ? s.hints
      : [1, 2, 3].map((level) => ({ level: level as 1 | 2 | 3, text: empty })),
    maxHints: s?.maxHints ?? 3,
    toolLevel: s?.toolLevel ?? "L1",
    toolNotes: {
      freeAlternative: n.freeAlternative ?? empty,
      paidEquivalent: n.paidEquivalent ?? empty,
      // Safety rules are edited one per line in English; Urdu kept when lines are unchanged.
      safetyRules: (n.safetyRules ?? []).map((r) => r.en).join("\n"),
      noCardOption: n.noCardOption ?? empty,
      walkthroughUrl: n.walkthroughUrl ?? "",
    },
    aiMode: s?.aiMode ?? "",
    checkType: s?.checkType ?? "quiz",
    checkConfig: JSON.stringify(s?.checkConfig ?? CHECK_TEMPLATES.quiz, null, 2),
    solutionMarkers: (s?.solutionMarkers ?? []).join("\n"),
    estimatedMinutes: s?.estimatedMinutes ? String(s.estimatedMinutes) : "",
  };
}

const opt = (v: LText) => (v.en.trim() ? cleanLText(v) : undefined);
const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

function toBody(f: FormState, original?: StaffStep) {
  const oldRules = original?.toolNotes?.safetyRules ?? [];
  const safetyRules = lines(f.toolNotes.safetyRules).map(
    (en) => oldRules.find((r) => r.en === en) ?? { en },
  );
  const toolNotes: ToolNotes = {
    freeAlternative: opt(f.toolNotes.freeAlternative),
    paidEquivalent: opt(f.toolNotes.paidEquivalent),
    safetyRules: safetyRules.length ? safetyRules : undefined,
    noCardOption: opt(f.toolNotes.noCardOption),
    walkthroughUrl: f.toolNotes.walkthroughUrl.trim() || undefined,
  };
  return {
    title: cleanLText(f.title),
    task: cleanLText(f.task),
    why: cleanLText(f.why),
    plantedProblems: f.plantedProblems.map((p) => ({
      title: cleanLText(p.title),
      symptom: cleanLText(p.symptom),
      realWorldContext: cleanLText(p.realWorldContext),
    })),
    hints: f.hints.filter((h) => h.text.en.trim()).map((h) => ({ level: h.level, text: cleanLText(h.text) })),
    maxHints: f.maxHints,
    toolLevel: f.toolLevel,
    toolNotes: JSON.parse(JSON.stringify(toolNotes)) as ToolNotes, // drops undefined keys
    ...(f.aiMode ? { aiMode: f.aiMode } : {}),
    checkType: f.checkType,
    checkConfig: JSON.parse(f.checkConfig) as Record<string, unknown>,
    solutionMarkers: lines(f.solutionMarkers),
    ...(f.estimatedMinutes ? { estimatedMinutes: Number(f.estimatedMinutes) } : {}),
  };
}

export function StepForm({
  projectId,
  step,
  requireUr,
  onDone,
  onCancel,
}: {
  projectId: string;
  step?: StaffStep;
  requireUr: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const [f, setF] = useState<FormState>(() => fromStep(step));
  const action = useAction();
  const [jsonError, setJsonError] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }));
  const setNote = <K extends keyof FormState["toolNotes"]>(k: K, v: FormState["toolNotes"][K]) =>
    setF((x) => ({ ...x, toolNotes: { ...x.toolNotes, [k]: v } }));

  const lt = (
    label: string,
    labelUr: string,
    value: LText,
    onChange: (v: LText) => void,
    max: number,
    multi = false,
    optional = false,
  ) => (
    <LTextInput
      label={label}
      labelUr={labelUr}
      value={value}
      onChange={onChange}
      maxLength={max}
      multiline={multi}
      optional={optional}
      requireUr={requireUr && !optional}
    />
  );

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          JSON.parse(f.checkConfig);
          setJsonError(false);
        } catch {
          setJsonError(true);
          return;
        }
        void action.run(async () => {
          const body = toBody(f, step);
          if (step) await api(`/steps/${step.id}`, { method: "PATCH", body });
          else await api(`/projects/${projectId}/steps`, { method: "POST", body });
          onDone();
        });
      }}
    >
      <h3 style={{ marginTop: 0 }}>{step ? t("edit") : t("add_step")}</h3>
      <ErrorBox error={action.error} />
      {lt(t("title"), t("title_ur"), f.title, (v) => set("title", v), 200)}
      {lt(t("task"), t("task_ur"), f.task, (v) => set("task", v), 8000, true)}
      {lt(t("why"), t("why_ur"), f.why, (v) => set("why", v), 8000, true)}

      <fieldset>
        <legend>{t("planted_problems")}</legend>
        {f.plantedProblems.map((p, i) => {
          const upd = (patch: Partial<PlantedProblem>) =>
            set(
              "plantedProblems",
              f.plantedProblems.map((x, j) => (j === i ? { ...x, ...patch } : x)),
            );
          return (
            <div key={i} className="card">
              {lt(t("title"), t("title_ur"), p.title, (v) => upd({ title: v }), 200)}
              {lt(t("symptom"), t("symptom"), p.symptom, (v) => upd({ symptom: v }), 2000, true)}
              {lt(t("real_world"), t("real_world"), p.realWorldContext, (v) => upd({ realWorldContext: v }), 2000, true)}
              <button
                type="button"
                className="danger small"
                onClick={() => set("plantedProblems", f.plantedProblems.filter((_, j) => j !== i))}
              >
                {t("remove")}
              </button>
            </div>
          );
        })}
        {f.plantedProblems.length < 2 && (
          <button
            type="button"
            className="secondary small"
            onClick={() =>
              set("plantedProblems", [...f.plantedProblems, { title: empty, symptom: empty, realWorldContext: empty }])
            }
          >
            {t("add")}
          </button>
        )}
      </fieldset>

      <fieldset>
        <legend>{t("hints")}</legend>
        {f.hints.map((h, i) => (
          <div key={i} className="row" style={{ alignItems: "flex-start" }}>
            <select
              style={{ width: "auto" }}
              value={h.level}
              aria-label={t("hint_level", { n: h.level })}
              onChange={(e) =>
                set(
                  "hints",
                  f.hints.map((x, j) => (j === i ? { ...x, level: Number(e.target.value) as 1 | 2 | 3 } : x)),
                )
              }
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {t("hint_level", { n })}
                </option>
              ))}
            </select>
            <div style={{ flex: 1 }}>
              {lt(
                t("hint_level", { n: h.level }),
                t("hint_level", { n: h.level }) + " (اردو)",
                h.text,
                (v) => set("hints", f.hints.map((x, j) => (j === i ? { ...x, text: v } : x))),
                2000,
                true,
              )}
            </div>
            <button
              type="button"
              className="danger small"
              onClick={() => set("hints", f.hints.filter((_, j) => j !== i))}
            >
              {t("remove")}
            </button>
          </div>
        ))}
        {f.hints.length < 5 && (
          <button
            type="button"
            className="secondary small"
            onClick={() =>
              set("hints", [...f.hints, { level: Math.min(3, f.hints.length + 1) as 1 | 2 | 3, text: empty }])
            }
          >
            {t("add")}
          </button>
        )}
        <Field label={t("max_hints")}>
          <input
            type="number"
            min={0}
            max={5}
            value={f.maxHints}
            onChange={(e) => set("maxHints", Number(e.target.value))}
          />
        </Field>
      </fieldset>

      <div className="grid2">
        <Field label={t("tool_level")}>
          <select value={f.toolLevel} onChange={(e) => set("toolLevel", e.target.value as ToolLevel)}>
            {TOOL_LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`tool_${l}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("ai_mode")}>
          <select value={f.aiMode} onChange={(e) => set("aiMode", e.target.value as AiMode | "")}>
            <option value="">{t("inherit")}</option>
            {AI_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`ai_${m}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <details open={f.toolLevel === "L3" || f.toolLevel === "L4"}>
        <summary>{t("tool_notes")}</summary>
        {lt(t("free_alt"), t("free_alt"), f.toolNotes.freeAlternative, (v) => setNote("freeAlternative", v), 2000, false, true)}
        {lt(t("paid_eq"), t("paid_eq"), f.toolNotes.paidEquivalent, (v) => setNote("paidEquivalent", v), 2000, false, true)}
        {lt(t("no_card"), t("no_card"), f.toolNotes.noCardOption, (v) => setNote("noCardOption", v), 2000, true, true)}
        <Field label={t("safety_rules")}>
          <textarea value={f.toolNotes.safetyRules} onChange={(e) => setNote("safetyRules", e.target.value)} />
        </Field>
        <Field label={t("walkthrough")}>
          <input
            type="url"
            pattern="https://.*"
            value={f.toolNotes.walkthroughUrl}
            onChange={(e) => setNote("walkthroughUrl", e.target.value)}
          />
        </Field>
      </details>

      <div className="grid2">
        <Field label={t("check_type")}>
          <select value={f.checkType} onChange={(e) => set("checkType", e.target.value as CheckType)}>
            {CHECK_TYPES.map((c) => (
              <option key={c} value={c}>
                {t(`check_${c}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("est_minutes")}>
          <input
            type="number"
            min={1}
            max={600}
            value={f.estimatedMinutes}
            onChange={(e) => set("estimatedMinutes", e.target.value)}
          />
        </Field>
      </div>
      <Field label={t("check_config")}>
        <textarea
          className="code"
          dir="ltr"
          spellCheck={false}
          value={f.checkConfig}
          onChange={(e) => set("checkConfig", e.target.value)}
        />
      </Field>
      {jsonError && <p className="alert error">{t("invalid_json")}</p>}
      <button
        type="button"
        className="secondary small"
        onClick={() => set("checkConfig", JSON.stringify(CHECK_TEMPLATES[f.checkType], null, 2))}
      >
        {t("use_template")}
      </button>
      <Field label={t("solution_markers")}>
        <textarea
          dir="ltr"
          value={f.solutionMarkers}
          onChange={(e) => set("solutionMarkers", e.target.value)}
        />
      </Field>

      <div className="row">
        <button disabled={action.busy}>{t("save")}</button>
        <button type="button" className="secondary" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
