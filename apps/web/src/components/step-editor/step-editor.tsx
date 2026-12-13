"use client";

import { AI_MODES, DIFFICULTIES, STEP_TYPES, TOOL_LEVELS, aiModeBlock } from "@stepwise/schema";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/app-provider";
import { ErrorBox } from "@/components/ui";
import type { ApiError } from "@/lib/api";
import type { MessageKey } from "@/lib/i18n";
import type { StudioStepOverview } from "@/lib/types";
import {
  CheckboxField,
  Ctx,
  Issues,
  ListField,
  LocalizedField,
  NumberField,
  SelectField,
  StringListField,
  TextField,
  useEditor,
  useField,
  useEnumLabel,
} from "./fields";
import { CheckList, HandInList } from "./hand-ins";
import { asArray, asObject, getIn, setIn, validate, type Draft, type Path } from "./model";
import { BankCtx, type BankContext } from "./quiz";

export interface EditorProps {
  initial: Draft;
  /** Problems the server knows about that the schema cannot see (e.g. a rubric from another track). */
  serverIssues?: { path: string; message: string }[];
  rubrics: StudioStepOverview["rubrics"];
  /** Question banks quizzes can draw from (7a.3). */
  bank?: BankContext;
  disabled?: boolean;
  saving: boolean;
  error: ApiError | null;
  onSave: (draft: Draft) => Promise<boolean>;
}

/** The typed step form: every StepDefinition field has a control, no JSON anywhere. */
export function StepEditor({ initial, serverIssues = [], rubrics, bank, disabled = false, saving, error, onSave }: EditorProps) {
  const { t } = useApp();
  const [draft, setDraft] = useState<Draft>(initial);
  const [dirty, setDirty] = useState(false);

  const issues = useMemo(() => {
    const m = validate(draft);
    for (const i of serverIssues) if (!m.has(i.path)) m.set(i.path, [i.message]);
    return m;
  }, [draft, serverIssues]);
  const count = [...issues.values()].reduce((n, l) => n + l.length, 0);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const ctx = useMemo(
    () => ({
      draft,
      issues,
      disabled,
      set: (path: Path, value: unknown) => {
        setDraft((d) => setIn(d, path, value));
        setDirty(true);
      },
    }),
    [draft, issues, disabled],
  );

  const bankCtx = useMemo<BankContext>(() => bank ?? { pools: [], scopeId: null, manageHref: "/studio/pools" }, [bank]);

  return (
    <BankCtx.Provider value={bankCtx}>
    <Ctx.Provider value={ctx}>
      <form
        className="step-editor"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave(draft).then((ok) => ok && setDirty(false));
        }}
      >
        <Section title={t("section_basics")}>
          <LocalizedField path={["title"]} label={t("title")} max={200} />
          <Basics />
        </Section>
        <Section title={t("section_task")}>
          <LocalizedField path={["instructions"]} label={t("instructions")} max={20000} multiline hint={t("instructions_hint")} />
          <LocalizedField path={["why"]} label={t("why")} max={20000} multiline optional hint={t("why_hint")} />
        </Section>
        <Section title={t("section_hand_in")}>
          <HandInList />
          <CheckList />
        </Section>
        <Section title={t("section_pass")}>
          <PassAndAi rubrics={rubrics} />
        </Section>
        <Section title={t("section_support")}>
          <Support />
        </Section>

        <div className="save-bar" role="region" aria-label={t("save_draft")}>
          <ErrorBox error={error} />
          <div className="row">
            <button disabled={disabled || saving}>{saving ? t("saving") : t("save_draft")}</button>
            <span className="muted">{dirty ? t("unsaved_changes") : t("all_saved")}</span>
            <span className="spacer" />
            <span className={count ? "badge" : "badge ok"}>
              {count ? t("to_fix_before_publish", { n: count }) : t("ready_to_publish")}
            </span>
          </div>
          {count > 0 && <IssueSummary issues={issues} />}
        </div>
      </form>
    </Ctx.Provider>
    </BankCtx.Provider>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card editor-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Basics() {
  const { t } = useApp();
  const label = useEnumLabel();
  const { draft, set } = useEditor();
  return (
    <div className="grid2">
      <SelectField
        path={["type"]}
        label={t("step_type")}
        hint={t("step_type_hint")}
        options={STEP_TYPES.map((v) => ({ value: v, label: label("step_type_", v) }))}
        onPick={(v) => {
          set(["type"], v);
          // A no-AI test never has AI help; leaving one keeps the time limit out of other steps.
          if (v === "no_ai_test") set(["aiMode"], "disabled");
          if (v !== "no_ai_test") {
            set(["timeLimitMinutes"], undefined);
            set(["assessmentKey"], undefined);
          }
          if (v === "practice" && draft.aiMode === "disabled") set(["aiMode"], "practice_full");
          // Graded steps never get full AI help: step down to hints.
          if (v === "graded" && draft.aiMode === "practice_full") set(["aiMode"], "graded_hint");
        }}
      />
      <SelectField
        path={["difficulty"]}
        label={t("difficulty")}
        options={DIFFICULTIES.map((v) => ({ value: v, label: t(`level_${v}` as MessageKey) }))}
      />
      <SelectField
        path={["toolLevel"]}
        label={t("tool_level")}
        empty={t("not_set")}
        options={TOOL_LEVELS.map((v) => ({ value: v, label: t(`tool_${v}` as MessageKey) }))}
      />
      <NumberField path={["estimatedMinutes"]} label={t("estimated_minutes")} min={1} max={600} optional />
    </div>
  );
}

const RULE_KINDS = ["automatic", "teacher", "peers", "ai_auto"] as const;
type RuleKind = (typeof RULE_KINDS)[number];

function ruleDefaults(kind: RuleKind): Draft {
  switch (kind) {
    case "automatic":
      return { kind };
    case "teacher":
      return { kind, requireChecksFirst: true };
    case "peers":
      return { kind, requiredApprovals: 2, teacherFallbackHours: 72 };
    case "ai_auto":
      return { kind, minConfidence: 0.75 };
  }
}

/** Who decides a pass (one rule, or several that must all agree), the rubric and AI help. */
function PassAndAi({ rubrics }: { rubrics: EditorProps["rubrics"] }) {
  const { t } = useApp();
  const label = useEnumLabel();
  const { draft, set, disabled } = useEditor();
  const rule = asObject(draft.passRule);
  const parts: Draft[] = rule.kind === "combined" ? asArray(rule.all) : rule.kind ? [rule] : [];
  const chosen = parts.map((p) => p.kind as RuleKind);

  const toggle = (k: RuleKind, on: boolean) => {
    const next = on
      ? RULE_KINDS.filter((x) => x === k || chosen.includes(x)).map((x) => parts.find((p) => p.kind === x) ?? ruleDefaults(x))
      : parts.filter((p) => p.kind !== k);
    set(["passRule"], next.length === 0 ? undefined : next.length === 1 ? next[0] : { kind: "combined", all: next });
  };
  const partPath = (k: RuleKind): Path =>
    rule.kind === "combined" ? ["passRule", "all", parts.findIndex((p) => p.kind === k)] : ["passRule"];

  return (
    <div className="stack">
      <fieldset className="field">
        <legend className="label">{t("pass_rule")}</legend>
        <span className="hint">{t("pass_rule_hint")}</span>
        {RULE_KINDS.map((k) => (
          <div key={k} className="rule-part">
            <label>
              <input type="checkbox" disabled={disabled} checked={chosen.includes(k)} onChange={(e) => toggle(k, e.target.checked)} />{" "}
              {label("pass_", k)}
            </label>
            {chosen.includes(k) && k === "teacher" && (
              <CheckboxField path={[...partPath(k), "requireChecksFirst"]} label={t("require_checks_first")} />
            )}
            {chosen.includes(k) && k === "peers" && (
              <div className="grid2">
                <NumberField path={[...partPath(k), "requiredApprovals"]} label={t("required_approvals")} min={1} max={2} />
                <NumberField path={[...partPath(k), "teacherFallbackHours"]} label={t("teacher_fallback_hours")} min={1} max={336} />
              </div>
            )}
            {chosen.includes(k) && k === "ai_auto" && (
              <NumberField path={[...partPath(k), "minConfidence"]} label={t("min_confidence_pct")} min={50} max={100} scale={0.01} />
            )}
          </div>
        ))}
        <Issues path={["passRule"]} deep />
      </fieldset>

      <RubricPicker rubrics={rubrics} needed={chosen.includes("peers") || chosen.includes("ai_auto")} />
      <AiModePicker aiAutoPass={chosen.includes("ai_auto")} />

      {draft.type === "no_ai_test" && (
        <div className="grid2">
          <NumberField path={["timeLimitMinutes"]} label={t("time_limit_minutes")} min={5} max={240} />
          <TextField
            path={["assessmentKey"]}
            label={t("assessment_key")}
            hint={t("assessment_key_hint")}
            max={80}
            placeholder="deploy-fix-broken-setup"
          />
        </div>
      )}
    </div>
  );
}

/** Hints, planted problems, tool notes and teacher-only solution markers. */
function Support() {
  const { t } = useApp();
  return (
    <div className="stack">
      <ListField
        path={["hints"]}
        label={t("hints")}
        hint={t("hints_hint")}
        max={5}
        addLabel={t("add_hint")}
        make={(hs) => ({ level: Math.min(3, Math.max(1, ...hs.map((h) => Number(h.level) || 1)) + (hs.length ? 1 : 0)), text: { en: "" } })}
        render={(p) => (
          <div className="stack">
            <SelectField
              path={[...p, "level"]}
              label={t("hint_level_label")}
              numeric
              options={[1, 2, 3].map((n) => ({ value: String(n), label: t(`hint_level_${n}` as MessageKey) }))}
            />
            <LocalizedField path={[...p, "text"]} label={t("hint_text")} max={2000} multiline />
          </div>
        )}
      />
      <NumberField path={["maxHints"]} label={t("max_hints")} min={0} max={5} />
      <ListField
        path={["plantedProblems"]}
        label={t("planted_problems")}
        hint={t("planted_problems_hint")}
        max={2}
        addLabel={t("add_problem")}
        make={() => ({ title: { en: "" }, symptom: { en: "" }, realWorldContext: { en: "" } })}
        render={(p) => (
          <div className="stack">
            <LocalizedField path={[...p, "title"]} label={t("problem_title")} max={200} />
            <LocalizedField path={[...p, "symptom"]} label={t("symptom")} max={2000} multiline />
            <LocalizedField path={[...p, "realWorldContext"]} label={t("real_world_context")} max={2000} multiline />
          </div>
        )}
      />
      <fieldset className="field">
        <legend className="label">{t("tool_notes")}</legend>
        <Issues path={["toolNotes"]} />
        <LocalizedField path={["toolNotes", "freeAlternative"]} label={t("free_alternative")} max={2000} optional />
        <LocalizedField path={["toolNotes", "paidEquivalent"]} label={t("paid_equivalent")} max={2000} optional />
        <LocalizedField path={["toolNotes", "noCardOption"]} label={t("no_card_option")} max={2000} optional />
        <ListField
          path={["toolNotes", "safetyRules"]}
          label={t("safety_rules")}
          max={10}
          addLabel={t("add_rule")}
          make={() => ({ en: "" })}
          render={(p) => <LocalizedField path={p} label={t("safety_rule")} max={2000} />}
        />
        <TextField path={["toolNotes", "walkthroughUrl"]} label={t("walkthrough_url")} max={2000} placeholder="https://" />
      </fieldset>
      <StringListField
        path={["solutionMarkers"]}
        label={t("solution_markers")}
        hint={t("solution_markers_hint")}
        max={50}
        maxLength={500}
      />
    </div>
  );
}

/** Every problem, with a readable location, so nothing is hidden in a collapsed list. */
function IssueSummary({ issues }: { issues: Map<string, string[]> }) {
  const { t } = useApp();
  const { draft } = useEditor();
  const where = (path: string) => {
    if (!path) return t("the_step");
    const parts = path.split(".");
    const out: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const next = parts[i + 1];
      if (p === "handIn" && next !== undefined) {
        out.push(`${t("hand_in")} «${String(getIn(draft, ["handIn", Number(next), "id"]) ?? Number(next) + 1)}»`);
        i++;
      } else if (p === "checks" && next !== undefined) {
        out.push(`${t("check")} ${Number(next) + 1}`);
        i++;
      } else if (/^\d+$/.test(p)) out.push(String(Number(p) + 1));
      else out.push(p);
    }
    return out.join(" › ");
  };
  return (
    <details className="issue-summary">
      <summary>{t("show_what_to_fix")}</summary>
      <ul>
        {[...issues.entries()].map(([p, msgs]) =>
          msgs.map((m, i) => (
            <li key={`${p}-${i}`}>
              <strong>{where(p)}</strong>: {m}
            </li>
          )),
        )}
      </ul>
    </details>
  );
}

/** How much AI help the learner gets on this step. Modes the step type or pass rule forbid are greyed out, with the reason. */
function AiModePicker({ aiAutoPass }: { aiAutoPass: boolean }) {
  const { t } = useApp();
  const label = useEnumLabel();
  const { draft, disabled } = useEditor();
  const [mode, setMode] = useField<string>(["aiMode"]);
  const type = STEP_TYPES.find((x) => x === draft.type);
  return (
    <fieldset className="field">
      <legend className="label">{t("ai_mode")}</legend>
      {AI_MODES.map((m) => {
        const block = type ? aiModeBlock(m, { type, aiAutoPass }) : null;
        return (
          <div key={m} className="choice">
            <label>
              <input
                type="radio"
                name="aiMode"
                value={m}
                checked={mode === m}
                disabled={disabled || (block !== null && mode !== m)}
                onChange={() => setMode(m)}
              />{" "}
              <strong>{label("ai_mode_", m)}</strong>
            </label>
            <span className="hint">{block ? t(`ai_block_${block}` as MessageKey) : t(`ai_mode_${m}_hint` as MessageKey)}</span>
          </div>
        );
      })}
      <Issues path={["aiMode"]} />
    </fieldset>
  );
}

/** The rubric human and AI reviewers score against, with its criteria so the teacher sees what they bind. */
function RubricPicker({ rubrics, needed }: { rubrics: EditorProps["rubrics"]; needed: boolean }) {
  const { t, locale } = useApp();
  const { draft } = useEditor();
  const chosen = rubrics.find((r) => r.id === draft.rubricId);
  const text = (l: { en: string; ur?: string }) => (locale === "ur" && l.ur) || l.en;
  return (
    <div className="stack">
      {rubrics.length === 0 ? (
        <div className="field">
          <span className="label">{t("rubric")}</span>
          <p className={needed ? "alert error" : "muted"}>{t("no_rubrics_in_track")}</p>
          <Issues path={["rubricId"]} />
        </div>
      ) : (
        <SelectField
          path={["rubricId"]}
          label={t("rubric")}
          hint={needed ? t("rubric_needed_hint") : t("rubric_hint")}
          empty={t("no_rubric")}
          options={rubrics.map((r) => ({ value: r.id, label: `${text(r.title)} · ${t("version_n", { n: r.version })}` }))}
        />
      )}
      {chosen && (
        <table className="rubric-preview">
          <caption className="muted small">{t("rubric_preview", { n: chosen.criteria.reduce((s, c) => s + c.maxPoints, 0) })}</caption>
          <tbody>
            {chosen.criteria.map((c) => (
              <tr key={c.id}>
                <td>{text(c.label)}</td>
                <td className="num">{t("points_n", { n: c.maxPoints })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
