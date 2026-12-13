"use client";

import { BankQuestion, MAX_QUIZ_QUESTIONS } from "@stepwise/schema";
import Link from "next/link";
import { createContext, useContext, useId, useState } from "react";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { PoolSummary } from "@/lib/types";
import { CheckboxField, Issues, NumberField, SelectField, useEditor } from "./fields";
import { asArray, getIn, type Draft, type Path } from "./model";

/*
 * Quiz settings (7a.3): attempts, shuffled options, and questions drawn at random from a
 * question bank. Bank questions keep their answer keys in the bank; the step only stores
 * which pool and how many.
 */

export interface BankContext {
  /** Pools this step can draw from (its institution's, then the platform's). */
  pools: PoolSummary[];
  /** Institution of the step's track (null for platform tracks): only its pools take new questions. */
  scopeId: string | null;
  /** Where to manage question banks. */
  manageHref: string;
  /** Saves a copy of a complete question to a pool. Absent when saving is not possible. */
  saveToBank?: (poolId: string, question: BankQuestion) => Promise<boolean>;
}

/** Saves a copy of a complete question to a pool (POST /studio/pools/:id/questions). */
export async function saveQuestionToPool(poolId: string, question: BankQuestion): Promise<boolean> {
  try {
    await api(`/studio/pools/${encodeURIComponent(poolId)}/questions`, { method: "POST", body: { question } });
    return true;
  } catch {
    return false;
  }
}

export const BankCtx = createContext<BankContext>({ pools: [], scopeId: null, manageHref: "/studio/pools" });
const useBank = () => useContext(BankCtx);

export function QuizSettings({ path }: { path: Path }) {
  const { t, locale } = useApp();
  const { draft, set, disabled } = useEditor();
  const { pools, manageHref } = useBank();
  const toggleId = useId();
  const fromBank = getIn(draft, [...path, "fromBank"]) as Draft | undefined;
  const fixed = asArray(getIn(draft, [...path, "questions"])).length;

  return (
    <div className="stack">
      <div className="grid2">
        <NumberField path={[...path, "attemptsAllowed"]} label={t("attempts_allowed")} min={1} max={10} />
        <CheckboxField path={[...path, "shuffleOptions"]} label={t("shuffle_options")} hint={t("shuffle_options_hint")} />
      </div>
      <fieldset className="card subtle">
        <legend className="label">{t("question_bank")}</legend>
        <div className="field checkbox">
          <label htmlFor={toggleId}>
            <input
              id={toggleId}
              type="checkbox"
              checked={!!fromBank}
              disabled={disabled}
              onChange={(e) => {
                const first = pools[0];
                set(
                  [...path, "fromBank"],
                  e.target.checked
                    ? { poolId: first?.id ?? "", count: Math.max(1, Math.min(5, first?.questionCount ?? 1)) }
                    : undefined,
                );
              }}
            />{" "}
            {t("draw_from_bank")}
          </label>
          <span className="hint">{t("draw_from_bank_hint")}</span>
        </div>
        {fromBank && (
          <div className="grid2">
            <SelectField
              path={[...path, "fromBank", "poolId"]}
              label={t("question_pool")}
              options={pools.map((p) => ({
                value: p.id,
                label: `${pick(p.title, locale)} · ${t("questions_n", { n: p.questionCount })}${
                  p.institutionId === null ? ` · ${t("platform_catalog")}` : ""
                }`,
              }))}
            />
            <NumberField
              path={[...path, "fromBank", "count"]}
              label={t("questions_to_draw")}
              hint={t("questions_total", { n: fixed + Number(fromBank.count ?? 0), max: MAX_QUIZ_QUESTIONS })}
              min={1}
              max={MAX_QUIZ_QUESTIONS}
            />
          </div>
        )}
        {fromBank && pools.length === 0 && <p className="muted">{t("no_pools_yet")}</p>}
        <Issues path={[...path, "fromBank"]} />
        <p className="small">
          <Link href={manageHref}>{t("manage_question_banks")}</Link>
        </p>
      </fieldset>
    </div>
  );
}

/**
 * "Save a copy to a question bank" for one fixed question: the question plus its answer key and
 * explanation from the quiz's check. Only offered once the question and its key are complete.
 */
export function SaveToBank({ handInId, questionPath }: { handInId: string; questionPath: Path }) {
  const { t, locale } = useApp();
  const { draft, disabled } = useEditor();
  const { pools, scopeId, saveToBank, manageHref } = useBank();
  const own = pools.filter((p) => p.institutionId === scopeId);
  const [poolId, setPoolId] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "saved" | "failed">("idle");
  const selectId = useId();
  if (!saveToBank) return null;

  const q = (getIn(draft, questionPath) ?? {}) as Draft;
  const check = asArray(draft.checks).find((c) => c.handInId === handInId && c.type === "multiple_choice");
  const answer = asArray(check?.answers).find((a) => a.questionId === q.id);
  const candidate = BankQuestion.safeParse({
    prompt: q.prompt,
    options: q.options,
    multiSelect: q.multiSelect ?? false,
    correct: answer?.correct,
    ...(answer?.explanation ? { explanation: answer.explanation } : {}),
  });
  const target = poolId || own[0]?.id || "";

  return (
    <div className="row small save-to-bank">
      {own.length === 0 ? (
        <Link href={manageHref}>{t("create_pool_to_save")}</Link>
      ) : !candidate.success ? (
        <span className="muted">{t("complete_to_save_to_bank")}</span>
      ) : (
        <>
          <label htmlFor={selectId}>{t("save_copy_to")}</label>
          <select id={selectId} value={target} disabled={disabled} onChange={(e) => setPoolId(e.target.value)}>
            {own.map((p) => (
              <option key={p.id} value={p.id}>
                {pick(p.title, locale)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="secondary small"
            disabled={disabled || state === "busy"}
            onClick={() => {
              setState("busy");
              void saveToBank(target, candidate.data).then((ok) => setState(ok ? "saved" : "failed"));
            }}
          >
            {t("save_to_bank")}
          </button>
          {state === "saved" && <span role="status">{t("saved_to_bank")}</span>}
          {state === "failed" && <span role="alert">{t("save_to_bank_failed")}</span>}
        </>
      )}
    </div>
  );
}
