"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useApp } from "@/components/app-provider";
import { Crumbs, PLATFORM_SCOPE, poolsHome, studioHome, studioScopes } from "@/components/studio";
import { ErrorBox, Field, LTextInput, Loading, cleanLText, useAction, useLoad } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { LText, PoolDetail, PoolSummary } from "@/lib/types";

export default function PoolsPage() {
  // useSearchParams needs a Suspense boundary so the page can still be pre-rendered.
  return (
    <Suspense fallback={<Loading />}>
      <Pools />
    </Suspense>
  );
}

/** Question banks of one scope (an institution, or the platform catalog). */
function Pools() {
  const { t, locale, me } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const scopes = studioScopes(me!, t("platform_catalog"));
  const requested = params.get("scope");
  const scope = scopes.some((s) => s.id === requested) ? requested! : scopes[0].id;
  const institutionId = scope === PLATFORM_SCOPE ? null : scope;
  const { data, error } = useLoad(
    (signal) => api<PoolSummary[]>(`/studio/pools${qs({ institutionId: institutionId ?? undefined })}`, { signal }),
    [scope],
  );

  return (
    <section>
      <Crumbs items={[{ label: t("studio"), href: studioHome(institutionId) }, { label: t("question_banks") }]} />
      <h1>{t("question_banks")}</h1>
      <p className="muted">{t("question_banks_intro")}</p>
      <Field label={t("scope")}>
        <select value={scope} onChange={(e) => router.replace(poolsHome(e.target.value === PLATFORM_SCOPE ? null : e.target.value))}>
          {scopes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      <ErrorBox error={error} />
      {!data && !error && <Loading />}
      {data && (
        <ul className="list card">
          {data.length === 0 && <li className="muted">{t("no_pools_yet")}</li>}
          {data.map((p) => (
            <li key={p.id} className="row">
              <Link href={`/studio/pools/${p.id}`}>{pick(p.title, locale)}</Link>
              <span className="muted">{t("questions_n", { n: p.questionCount })}</span>
            </li>
          ))}
        </ul>
      )}
      {data && <NewPool institutionId={institutionId} />}
    </section>
  );
}

function NewPool({ institutionId }: { institutionId: string | null }) {
  const { t } = useApp();
  const router = useRouter();
  const action = useAction();
  const [title, setTitle] = useState<LText>({ en: "" });
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          const pool = await api<PoolDetail>("/studio/pools", {
            method: "POST",
            body: { institutionId, title: cleanLText(title) },
          });
          router.push(`/studio/pools/${pool.id}`);
        });
      }}
    >
      <h2>{t("new_pool")}</h2>
      <ErrorBox error={action.error} />
      <LTextInput label={t("pool_title")} labelUr={t("title_ur")} value={title} onChange={setTitle} maxLength={200} />
      <button disabled={action.busy || !title.en.trim()}>{t("create")}</button>
    </form>
  );
}
