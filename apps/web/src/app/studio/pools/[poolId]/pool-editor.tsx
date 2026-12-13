"use client";

import type { BankQuestion } from "@stepwise/schema";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { BankQuestionForm, blankBankQuestion } from "@/components/step-editor/bank-question-form";
import type { Draft } from "@/components/step-editor/model";
import { Crumbs, poolsHome, studioHome } from "@/components/studio";
import { ErrorBox, LTextInput, Loading, cleanLText, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { LText, PoolDetail } from "@/lib/types";

/** One question pool: its title and questions (with answer keys), all editable in forms. */
export function PoolEditor({ poolId }: { poolId: string }) {
  const { t, locale } = useApp();
  const router = useRouter();
  const url = `/studio/pools/${encodeURIComponent(poolId)}`;
  const { data, error, setData } = useLoad((signal) => api<PoolDetail>(url, { signal }), [url]);
  const action = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  // Bumped after adding, so the "new question" form starts blank again.
  const [added, setAdded] = useState(0);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  const run = async (fn: () => Promise<PoolDetail>) => {
    const next = await action.run(fn);
    if (next) setData(next);
    return !!next;
  };
  const add = (question: BankQuestion) =>
    run(async () => (await api<{ pool: PoolDetail }>(`${url}/questions`, { method: "POST", body: { question } })).pool).then(
      (ok) => {
        if (ok) setAdded((n) => n + 1);
        return ok;
      },
    );

  return (
    <section>
      <Crumbs
        items={[
          { label: t("studio"), href: studioHome(data.institutionId) },
          { label: t("question_banks"), href: poolsHome(data.institutionId) },
          { label: pick(data.title, locale) },
        ]}
      />
      <h1>{pick(data.title, locale)}</h1>
      <p className="muted">{t("pool_intro")}</p>
      <ErrorBox error={action.error} />
      <RenamePool
        key={data.updatedAt}
        title={data.title}
        busy={action.busy}
        onSave={(title) => run(() => api<PoolDetail>(url, { method: "PATCH", body: { title } }))}
      />

      <h2>{t("questions_n", { n: data.questionCount })}</h2>
      <ol className="stack pool-questions">
        {data.questions.map((q, i) => (
          <li key={q.id} className="card">
            {editing === q.id ? (
              <BankQuestionForm
                initial={q.question as unknown as Draft}
                submitLabel={t("save")}
                busy={action.busy}
                onCancel={() => setEditing(null)}
                onSubmit={(question) =>
                  run(() => api<PoolDetail>(`${url}/questions/${q.id}`, { method: "PUT", body: { question } })).then((ok) => {
                    if (ok) setEditing(null);
                    return ok;
                  })
                }
              />
            ) : (
              <div className="stack">
                <strong>
                  {i + 1}. {pick(q.question.prompt, locale)}
                </strong>
                <ul className="small">
                  {q.question.options.map((o) => (
                    <li key={o.id}>
                      {q.question.correct.includes(o.id) ? "✓ " : ""}
                      {pick(o.label, locale)}
                    </li>
                  ))}
                </ul>
                <div className="row">
                  <button type="button" className="secondary small" onClick={() => setEditing(q.id)}>
                    {t("edit")}
                  </button>
                  <button
                    type="button"
                    className="secondary small"
                    disabled={action.busy}
                    onClick={() => {
                      if (confirm(t("confirm_remove_question")))
                        void run(() => api<PoolDetail>(`${url}/questions/${q.id}`, { method: "DELETE" }));
                    }}
                  >
                    {t("remove")}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>

      <h2>{t("add_question")}</h2>
      <BankQuestionForm key={added} initial={blankBankQuestion()} submitLabel={t("add_to_pool")} busy={action.busy} onSubmit={add} />

      {data.questionCount === 0 && (
        <button
          type="button"
          className="danger"
          disabled={action.busy}
          onClick={() => {
            if (!confirm(t("confirm_delete_pool"))) return;
            void action.run(async () => {
              await api(url, { method: "DELETE" });
              router.replace(poolsHome(data.institutionId));
            });
          }}
        >
          {t("delete_pool")}
        </button>
      )}
    </section>
  );
}

function RenamePool({ title, busy, onSave }: { title: LText; busy: boolean; onSave: (t: LText) => Promise<boolean> }) {
  const { t } = useApp();
  const [value, setValue] = useState<LText>(title);
  const changed = value.en !== title.en || (value.ur ?? "") !== (title.ur ?? "");
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(cleanLText(value));
      }}
    >
      <LTextInput label={t("pool_title")} labelUr={t("title_ur")} value={value} onChange={setValue} maxLength={200} />
      <button disabled={busy || !changed || !value.en.trim()}>{t("save")}</button>
    </form>
  );
}
