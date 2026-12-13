"use client";

import { FILE_KINDS, GITHUB_RULE_KINDS, HAND_IN_TYPES, MAX_UPLOAD_BYTES, type HandInType } from "@stepwise/schema";
import { useId, useState } from "react";
import { useApp } from "@/components/app-provider";
import {
  CheckboxField,
  Issues,
  ListField,
  LocalizedField,
  MultiCheckField,
  NumberField,
  SelectField,
  StringListField,
  TextField,
  useEditor,
  useEnumLabel,
} from "./fields";
import { asArray, getIn, newCheck, newHandIn, nextOptionId, nextQuestionId, type Draft, type Path } from "./model";
import { QuizSettings, SaveToBank } from "./quiz";

const MB = 1024 * 1024;

/** What the learner hands in. Switching the type keeps the prompt and drops checks that no longer fit. */
export function HandInList() {
  const { t } = useApp();
  const { draft } = useEditor();
  const ids = () => asArray(draft.handIn).map((h) => String(h.id ?? ""));
  return (
    <ListField
      path={["handIn"]}
      label={t("hand_ins")}
      hint={t("hand_ins_hint")}
      max={10}
      min={1}
      addLabel={t("add_hand_in")}
      make={() => newHandIn("short_written", ids())}
      render={(p) => <HandInEditor path={p} />}
    />
  );
}

function HandInEditor({ path }: { path: Path }) {
  const { t } = useApp();
  const label = useEnumLabel();
  const { draft, set } = useEditor();
  const item = (getIn(draft, path) ?? {}) as Draft;
  const type = item.type as HandInType | undefined;

  const changeType = (next: HandInType | undefined) => {
    if (!next || next === type) return;
    const taken = asArray(draft.handIn).map((h) => String(h.id ?? "")).filter((x) => x !== item.id);
    set(path, newHandIn(next, taken, item));
    // A check reads one hand-in of its own type; checks for the old type no longer apply.
    set(["checks"], asArray(draft.checks).filter((c) => c.handInId !== item.id));
  };

  return (
    <div className="stack">
      <div className="grid2">
        <SelectField
          path={[...path, "type"]}
          label={t("hand_in_type")}
          options={HAND_IN_TYPES.map((v) => ({ value: v, label: label("handin_", v) }))}
          onPick={changeType}
        />
        <p className="muted small">
          {t("reference")}: <code>{String(item.id ?? "")}</code>
        </p>
      </div>
      <LocalizedField path={[...path, "prompt"]} label={t("hand_in_prompt")} max={20000} multiline />
      <CheckboxField path={[...path, "required"]} label={t("required_hand_in")} />
      {type === "multiple_choice" && (
        <>
          <QuizSettings path={path} />
          <QuestionsEditor path={[...path, "questions"]} handInId={String(item.id ?? "")} fromBank={!!item.fromBank} />
        </>
      )}
      {type === "short_written" && (
        <div className="grid2">
          <NumberField path={[...path, "minWords"]} label={t("min_words")} hint={t("written_min_words_hint")} min={0} max={2000} />
          <NumberField path={[...path, "maxWords"]} label={t("max_words")} hint={t("written_max_words_hint")} min={1} max={2000} />
        </div>
      )}
      {type === "link" && (
        <TextField path={[...path, "pathHint"]} label={t("path_hint")} hint={t("path_hint_hint")} max={200} placeholder="/health" />
      )}
      {type === "github_repo" && (
        <>
          <div className="grid2">
            <TextField path={[...path, "branch"]} label={t("branch")} max={100} placeholder="main" optional={false} />
            <TextField path={[...path, "folder"]} label={t("repo_folder")} hint={t("repo_folder_hint")} max={200} placeholder="site" />
            <TextField
              path={[...path, "templateRepo"]}
              label={t("template_repo")}
              hint={t("template_repo_hint")}
              max={140}
              placeholder="stepwise-org/starter-site"
            />
            <TextField
              path={[...path, "repoNamePattern"]}
              label={t("repo_name_pattern")}
              hint={t("repo_name_pattern_hint")}
              max={100}
              placeholder="stepwise-*"
            />
          </div>
          <p className="hint">{t("public_repos_only")}</p>
        </>
      )}
      {type === "file_upload" && (
        <>
          <MultiCheckField
            path={[...path, "accept"]}
            label={t("allowed_file_types")}
            options={FILE_KINDS.map((k) => ({ value: k, label: k.toUpperCase() }))}
          />
          <div className="grid2">
            <NumberField path={[...path, "maxFiles"]} label={t("max_files")} min={1} max={10} />
            <NumberField
              path={[...path, "maxSizeBytes"]}
              label={t("max_size_mb")}
              min={0.1}
              max={MAX_UPLOAD_BYTES / MB}
              step={0.5}
              scale={MB}
            />
          </div>
        </>
      )}
      {type === "pasted_output" && (
        <NumberField path={[...path, "maxChars"]} label={t("max_chars")} min={1} max={20000} />
      )}
    </div>
  );
}

/** Fixed questions every learner gets. Optional when the quiz draws from a question bank. */
function QuestionsEditor({ path, handInId, fromBank }: { path: Path; handInId: string; fromBank: boolean }) {
  const { t } = useApp();
  const { draft } = useEditor();
  return (
    <ListField
      path={path}
      label={fromBank ? t("fixed_questions") : t("questions")}
      max={20}
      min={fromBank ? 0 : 1}
      addLabel={t("add_question")}
      make={(qs) => ({
        id: nextQuestionId(qs.map((q) => String(q.id))),
        prompt: { en: "" },
        options: [
          { id: "a", label: { en: "" } },
          { id: "b", label: { en: "" } },
        ],
        multiSelect: false,
      })}
      render={(qp, qi) => (
        <div className="stack">
          <LocalizedField path={[...qp, "prompt"]} label={t("question", { n: qi + 1 })} max={2000} />
          <ListField
            path={[...qp, "options"]}
            label={t("options")}
            max={6}
            min={2}
            addLabel={t("add_option")}
            make={(os) => ({ id: nextOptionId(os.map((o) => String(o.id))), label: { en: "" } })}
            render={(op) => <LocalizedField path={[...op, "label"]} label={t("option", { n: String(getIn(draft, [...op, "id"]) ?? "") })} max={200} />}
          />
          <CheckboxField path={[...qp, "multiSelect"]} label={t("multi_select")} />
          <SaveToBank handInId={handInId} questionPath={qp} />
        </div>
      )}
    />
  );
}

/** Automatic checks, each bound to one hand-in of the same type. */
export function CheckList() {
  const { t } = useApp();
  const label = useEnumLabel();
  const { draft, set, disabled } = useEditor();
  const handIns = asArray(draft.handIn);
  const checks = asArray(draft.checks);
  const unchecked = handIns.filter((h) => h.id && !checks.some((c) => c.handInId === h.id));
  return (
    <fieldset className="field list-field">
      <legend className="label">{t("checks")}</legend>
      <span className="hint">{t("checks_hint")}</span>
      <Issues path={["checks"]} />
      <ol>
        {checks.map((c, i) => {
          const h = handIns.find((x) => x.id === c.handInId);
          return (
            <li key={i} className="list-item">
              <div className="list-item-tools row">
                <strong>
                  {label("handin_", String(c.type))} · <code>{String(c.handInId)}</code>
                </strong>
                <span className="spacer" />
                <button
                  type="button"
                  className="danger small"
                  disabled={disabled}
                  onClick={() => set(["checks"], checks.filter((_, j) => j !== i))}
                >
                  {t("remove")}
                </button>
              </div>
              <Issues path={["checks", i, "handInId"]} />
              <CheckEditor path={["checks", i]} handIn={h} />
            </li>
          );
        })}
      </ol>
      {unchecked.length > 0 && (
        <div className="row">
          {unchecked.map((h) => (
            <button
              key={String(h.id)}
              type="button"
              className="secondary small"
              disabled={disabled}
              onClick={() => set(["checks"], [...checks, newCheck(h)])}
            >
              + {t("add_check_for", { ref: String(h.id) })}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function CheckEditor({ path, handIn }: { path: Path; handIn?: Draft }) {
  const { t } = useApp();
  const { draft } = useEditor();
  const check = (getIn(draft, path) ?? {}) as Draft;
  switch (check.type) {
    case "multiple_choice":
      return <AnswerKey path={path} handIn={handIn} />;
    case "short_written":
      return (
        <div className="stack">
          <p className="hint">{t("written_check_intro")}</p>
          <NumberField path={[...path, "minWords"]} label={t("check_min_words")} hint={t("check_min_words_hint")} min={1} max={2000} optional />
          <StringTerms path={[...path, "mustMention"]} label={t("must_mention")} />
        </div>
      );
    case "link":
      return (
        <div className="stack">
          <div className="grid2">
            <NumberField path={[...path, "expectStatus"]} label={t("expect_status")} hint={t("expect_status_hint")} min={100} max={599} />
            <TextField path={[...path, "path"]} label={t("check_path")} max={200} placeholder="/health" />
          </div>
          <TextField path={[...path, "bodyContains"]} label={t("body_contains")} hint={t("body_contains_hint")} max={200} />
          <JsonFieldEditor path={[...path, "jsonField"]} />
          <NumberField
            path={[...path, "maxResponseMs"]}
            label={t("max_response_seconds")}
            hint={t("max_response_seconds_hint")}
            min={0.1}
            max={30}
            step={0.1}
            scale={1000}
            optional
          />
        </div>
      );
    case "github_repo":
      return (
        <div className="stack">
          <ListField
            path={[...path, "rules"]}
            label={t("github_rules")}
            max={20}
            min={1}
            addLabel={t("add_rule")}
            make={() => ({ kind: "file_exists", path: "" })}
            render={(rp) => <GithubRuleEditor path={rp} handIn={handIn} />}
          />
          <CheckboxField path={[...path, "requirePushAfterStepStart"]} label={t("push_after_start")} />
        </div>
      );
    case "file_upload":
      return (
        <div className="stack">
          <NumberField path={[...path, "minFiles"]} label={t("min_files")} min={1} max={10} />
          <MultiCheckField
            path={[...path, "requireKinds"]}
            label={t("require_kinds")}
            options={FILE_KINDS.map((k) => ({ value: k, label: k.toUpperCase() }))}
            optional
          />
        </div>
      );
    case "pasted_output":
      return (
        <div className="stack">
          <StringTerms path={[...path, "mustContain"]} label={t("must_contain")} />
          <StringTerms path={[...path, "mustNotContain"]} label={t("must_not_contain")} />
          <CheckboxField path={[...path, "caseSensitive"]} label={t("case_sensitive")} />
        </div>
      );
    default:
      return null;
  }
}

/** Plain substrings (never regular expressions) that learner text must or must not contain. */
function StringTerms({ path, label }: { path: Path; label: string }) {
  const { t } = useApp();
  return <StringListField path={path} label={label} hint={t("terms_hint")} max={20} maxLength={200} optional />;
}

function GithubRuleEditor({ path, handIn }: { path: Path; handIn?: Draft }) {
  const { t } = useApp();
  const label = useEnumLabel();
  const { draft, set } = useEditor();
  const kind = getIn(draft, [...path, "kind"]) as string | undefined;
  const folder = typeof handIn?.folder === "string" && handIn.folder ? handIn.folder : undefined;
  const branch = typeof handIn?.branch === "string" && handIn.branch ? handIn.branch : "main";
  const pathHint = folder ? t("repo_path_in_folder", { folder }) : t("repo_path_hint");
  const defaults: Record<string, Draft> = {
    repo_exists: {},
    file_exists: { path: "" },
    file_absent: { path: "" },
    file_contains: { path: "", text: "" },
    workflow_passed: { workflowFile: ".github/workflows/ci.yml" },
    pr_merged: {},
    tag_exists: {},
  };
  return (
    <div className="grid2">
      <SelectField
        path={[...path, "kind"]}
        label={t("rule")}
        options={GITHUB_RULE_KINDS.map((k) => ({ value: k, label: label("rule_", k) }))}
        onPick={(k) => k && set(path, { kind: k, ...defaults[k] })}
      />
      {(kind === "file_exists" || kind === "file_absent" || kind === "file_contains") && (
        <TextField path={[...path, "path"]} label={t("repo_path")} hint={pathHint} max={200} placeholder="index.html" optional={false} />
      )}
      {kind === "file_contains" && (
        <TextField path={[...path, "text"]} label={t("file_must_contain")} hint={t("file_must_contain_hint")} max={200} optional={false} />
      )}
      {kind === "workflow_passed" && (
        <TextField path={[...path, "workflowFile"]} label={t("workflow_file")} max={200} optional={false} />
      )}
      {kind === "pr_merged" && (
        <TextField path={[...path, "into"]} label={t("pr_into_branch")} hint={t("pr_into_branch_hint", { branch })} max={100} placeholder={branch} />
      )}
      {kind === "tag_exists" && (
        <TextField path={[...path, "pattern"]} label={t("tag_pattern")} hint={t("tag_pattern_hint")} max={100} placeholder="v1.*" />
      )}
    </div>
  );
}

/** The quiz answer key: for each question of the bound hand-in, which options are right. */
function AnswerKey({ path, handIn }: { path: Path; handIn?: Draft }) {
  const { t, locale } = useApp();
  const { draft, set, disabled } = useEditor();
  const questions = asArray(handIn?.questions);
  const answers = asArray(getIn(draft, [...path, "answers"]));
  // Answers follow the questions: one per question, in the same order.
  const answerFor = (qid: unknown) => answers.find((a) => a.questionId === qid);
  const writeAnswers = (next: Draft[]) => set([...path, "answers"], next);
  const update = (qid: unknown, patch: Draft) =>
    writeAnswers(
      questions.map((q) => {
        const a = answerFor(q.id) ?? { questionId: q.id, correct: [] };
        return q.id === qid ? { ...a, ...patch } : a;
      }),
    );
  return (
    <div className="stack">
      <NumberField path={[...path, "passMark"]} label={t("pass_mark_pct")} min={0} max={100} scale={0.01} />
      <Issues path={[...path, "answers"]} />
      {questions.map((q, qi) => {
        const a = answerFor(q.id);
        const correct = asArray<string>(a?.correct);
        const ai = answers.indexOf(a as Draft);
        const text = (q.prompt as { en?: string; ur?: string } | undefined) ?? {};
        return (
          <div key={String(q.id)} className="card subtle">
            <strong>
              {qi + 1}. {(locale === "ur" && text.ur) || text.en || t("question", { n: qi + 1 })}
            </strong>
            <div className="row">
              {asArray(q.options).map((o) => {
                const lbl = (o.label as { en?: string; ur?: string } | undefined) ?? {};
                return (
                  <label key={String(o.id)}>
                    <input
                      type={q.multiSelect ? "checkbox" : "radio"}
                      name={`${String(handIn?.id)}-${String(q.id)}`}
                      disabled={disabled}
                      checked={correct.includes(String(o.id))}
                      onChange={(e) => {
                        const ids = asArray(q.options).map((x) => String(x.id));
                        const next = q.multiSelect
                          ? ids.filter((x) => (x === o.id ? e.target.checked : correct.includes(x)))
                          : [String(o.id)];
                        update(q.id, { correct: next });
                      }}
                    />{" "}
                    {(locale === "ur" && lbl.ur) || lbl.en || String(o.id)}
                  </label>
                );
              })}
            </div>
            {ai >= 0 && (
              <>
                <Issues path={[...path, "answers", ai]} deep />
                <LocalizedField path={[...path, "answers", ai, "explanation"]} label={t("explanation")} max={2000} optional />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

type ValueKind = "text" | "number" | "true" | "false" | "null";
const kindOf = (v: unknown): ValueKind =>
  typeof v === "number" ? "number" : v === true ? "true" : v === false ? "false" : v === null ? "null" : "text";
const valueFor: Record<ValueKind, unknown> = { text: "", number: 0, true: true, false: false, null: null };

/** "The response is JSON and this field equals this value": a dot path plus a typed value, never raw JSON. */
function JsonFieldEditor({ path }: { path: Path }) {
  const { t } = useApp();
  const { draft, set, disabled } = useEditor();
  const toggleId = useId();
  const kindId = useId();
  const field = getIn(draft, path) as Draft | undefined;
  // Kept apart from the value: clearing a number must not turn the field into text.
  const [picked, setPicked] = useState<ValueKind | null>(field && field.equals !== undefined ? kindOf(field.equals) : null);
  const kind = field && field.equals !== undefined ? kindOf(field.equals) : (picked ?? "text");
  return (
    <fieldset className="card subtle">
      <legend className="label">{t("json_field")}</legend>
      <div className="field checkbox">
        <label htmlFor={toggleId}>
          <input
            id={toggleId}
            type="checkbox"
            checked={!!field}
            disabled={disabled}
            onChange={(e) => set(path, e.target.checked ? { path: "status", equals: "ok" } : undefined)}
          />{" "}
          {t("json_field_toggle")}
        </label>
        <span className="hint">{t("json_field_hint")}</span>
      </div>
      {field && (
        <div className="grid2">
          <TextField path={[...path, "path"]} label={t("json_path")} hint={t("json_path_hint")} max={200} placeholder="data.items.0.id" optional={false} />
          <div className="field">
            <label className="label" htmlFor={kindId}>
              {t("json_value_kind")}
            </label>
            <select id={kindId} value={kind} disabled={disabled} onChange={(e) => {
                const next = e.target.value as ValueKind;
                setPicked(next);
                set([...path, "equals"], valueFor[next]);
              }}
            >
              {(["text", "number", "true", "false", "null"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`json_kind_${k}`)}
                </option>
              ))}
            </select>
          </div>
          {kind === "text" && <TextField path={[...path, "equals"]} label={t("json_value")} max={200} optional={false} />}
          {kind === "number" && (
            <NumberField path={[...path, "equals"]} label={t("json_value")} min={-1e12} max={1e12} step={0.000001} />
          )}
        </div>
      )}
      <Issues path={path} />
    </fieldset>
  );
}
