"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { formatLeft, useTimeLeft } from "@/components/countdown";
import { ErrorBox, Loading, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { AssessmentKind, AssessmentSession } from "@/lib/types";

/** Timed multiple-choice test. Starting it (or reopening the page) resumes the same attempt and deadline. */
export function TestView({ enrollmentId, kind }: { enrollmentId: string; kind: AssessmentKind }) {
  const { t, locale } = useApp();
  const base = `/enrollments/${encodeURIComponent(enrollmentId)}/assessments/${kind}`;
  const { data, error } = useLoad(
    (signal) => api<AssessmentSession>(`${base}/start`, { method: "POST", signal }),
    [base],
  );
  const action = useAction();
  const [answers, setAnswers] = useState<number[][]>([]);
  const [result, setResult] = useState<{ score: number; late: boolean } | null>(null);
  const left = useTimeLeft(data?.deadlineAt);

  const back = <Link href={`/learn/${enrollmentId}`}>← {t("back")}</Link>;
  if (error)
    return (
      <section>
        {back}
        <ErrorBox error={error} />
      </section>
    );
  if (!data) return <Loading />;
  if (result)
    return (
      <section>
        {back}
        <h1>{pick(data.title, locale)}</h1>
        <p className="alert ok">{t("test_result", { score: Math.round(result.score * 100) })}</p>
      </section>
    );

  const toggle = (qi: number, oi: number) =>
    setAnswers((prev) => {
      const next = data.questions.map((_, i) => prev[i] ?? []);
      next[qi] = next[qi].includes(oi) ? next[qi].filter((x) => x !== oi) : [...next[qi], oi].sort();
      return next;
    });

  return (
    <section>
      {back}
      <h1>{pick(data.title, locale)}</h1>
      <p className="alert info">{t("test_no_ai")}</p>
      <p className={`timer ${left === 0 ? "late" : ""}`} aria-live="polite">
        {left === 0 ? t("time_up") : t("time_left", { time: formatLeft(left ?? 0) })}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            const body = { answers: data.questions.map((_, i) => answers[i] ?? []) };
            setResult(await api<{ score: number; late: boolean }>(`${base}/submit`, { method: "POST", body }));
          });
        }}
      >
        {data.questions.map((q, qi) => (
          <fieldset key={qi}>
            <legend>
              {qi + 1}. {pick(q.prompt, locale)}
            </legend>
            {q.options.map((o, oi) => (
              <label key={oi} className="option">
                <input type="checkbox" checked={(answers[qi] ?? []).includes(oi)} onChange={() => toggle(qi, oi)} />
                {pick(o, locale)}
              </label>
            ))}
          </fieldset>
        ))}
        <ErrorBox error={action.error} />
        <button disabled={action.busy}>{t("submit_test")}</button>
      </form>
    </section>
  );
}
