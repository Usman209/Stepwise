"use client";

import { BankQuestion } from "@stepwise/schema";
import { useMemo, useState } from "react";
import { useApp } from "@/components/app-provider";
import { CheckboxField, Ctx, Issues, ListField, LocalizedField } from "./fields";
import { asArray, nextOptionId, pathKey, setIn, type Draft, type Path } from "./model";

/** A blank question: two options, single choice. */
export const blankBankQuestion = (): Draft => ({
  prompt: { en: "" },
  options: [
    { id: "a", label: { en: "" } },
    { id: "b", label: { en: "" } },
  ],
  multiSelect: false,
  correct: [],
});

/** The schema's problems with a bank question, by dotted path. */
function issuesOf(draft: Draft): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const r = BankQuestion.safeParse(draft);
  if (!r.success)
    for (const i of r.error.issues) {
      const k = pathKey(i.path as Path);
      out.set(k, [...(out.get(k) ?? []), i.message]);
    }
  return out;
}

/**
 * One question bank question with its answer key, in the same typed controls as the step
 * editor. Saving is only possible once the question is complete.
 */
export function BankQuestionForm({
  initial,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: Draft;
  submitLabel: string;
  busy: boolean;
  onSubmit: (question: BankQuestion) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const { t, locale } = useApp();
  const [draft, setDraft] = useState<Draft>(initial);
  const issues = useMemo(() => issuesOf(draft), [draft]);
  const ctx = useMemo(
    () => ({
      draft,
      issues,
      disabled: busy,
      set: (path: Path, value: unknown) => setDraft((d) => setIn(d, path, value)),
    }),
    [draft, issues, busy],
  );
  const options = asArray(draft.options);
  const correct = asArray<string>(draft.correct);
  const multi = !!draft.multiSelect;
  const setCorrect = (next: string[]) => ctx.set(["correct"], next);

  return (
    <Ctx.Provider value={ctx}>
      <form
        className="card stack bank-question"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = BankQuestion.safeParse(draft);
          if (parsed.success) void onSubmit(parsed.data);
        }}
      >
        <LocalizedField path={["prompt"]} label={t("question_text")} max={2000} multiline />
        <ListField
          path={["options"]}
          label={t("options")}
          min={2}
          max={6}
          addLabel={t("add_option")}
          make={(os) => ({ id: nextOptionId(os.map((o) => String(o.id))), label: { en: "" } })}
          render={(op, i) => (
            <LocalizedField path={[...op, "label"]} label={t("option", { n: String(options[i]?.id ?? "") })} max={200} />
          )}
        />
        <CheckboxField path={["multiSelect"]} label={t("multi_select")} />
        <fieldset>
          <legend className="label">{t("correct_options")}</legend>
          <div className="row">
            {options.map((o) => {
              const id = String(o.id);
              const lbl = (o.label as { en?: string; ur?: string } | undefined) ?? {};
              return (
                <label key={id}>
                  <input
                    type={multi ? "checkbox" : "radio"}
                    name="correct"
                    disabled={busy}
                    checked={correct.includes(id)}
                    onChange={(e) =>
                      setCorrect(
                        multi
                          ? options.map((x) => String(x.id)).filter((x) => (x === id ? e.target.checked : correct.includes(x)))
                          : [id],
                      )
                    }
                  />{" "}
                  {(locale === "ur" && lbl.ur) || lbl.en || id}
                </label>
              );
            })}
          </div>
          <Issues path={["correct"]} deep />
        </fieldset>
        <LocalizedField path={["explanation"]} label={t("explanation")} max={2000} optional />
        <div className="row">
          <button disabled={busy || issues.size > 0}>{submitLabel}</button>
          {onCancel && (
            <button type="button" className="secondary" onClick={onCancel}>
              {t("cancel")}
            </button>
          )}
          {issues.size > 0 && <span className="muted small">{t("complete_question_first")}</span>}
        </div>
      </form>
    </Ctx.Provider>
  );
}
