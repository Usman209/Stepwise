"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PLATFORM_SCOPE, poolsHome, studioScopes } from "@/components/studio";
import { useApp } from "@/components/app-provider";
import { TrackMetaFields } from "@/components/track-meta";
import { Badge, ErrorBox, Field, LTextInput, Loading, cleanLText, useAction, useLoad } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type {
  AiMode,
  LText,
  Locale,
  Page,
  StaffTrack,
  TrackLevel,
  TrackListItem,
  TrackStatus,
} from "@/lib/types";

export default function StudioPage() {
  // useSearchParams needs a Suspense boundary so the page can still be pre-rendered.
  return (
    <Suspense fallback={<Loading />}>
      <Studio />
    </Suspense>
  );
}

function Studio() {
  const { t, locale, me } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  // StudioGuard (layout) guarantees a signed-in user with at least one scope.
  const scopes = studioScopes(me!, t("platform_catalog"));
  const requested = params.get("scope");
  const scope = scopes.some((s) => s.id === requested) ? requested! : scopes[0].id;
  const setScope = (id: string) => router.replace(`/studio?scope=${encodeURIComponent(id)}`);
  const [status, setStatus] = useState<TrackStatus | "">("");
  const [creating, setCreating] = useState(false);
  const institutionId = scope === PLATFORM_SCOPE ? undefined : scope;
  const { data, error } = useLoad(
    (signal) => api<Page<TrackListItem>>(`/tracks/manage${qs({ institutionId, status, limit: 50 })}`, { signal }),
    [scope, status],
  );

  return (
    <section>
      <h1>{t("studio")}</h1>
      <p className="muted">{t("studio_intro")}</p>
      <p>
        <Link href={poolsHome(institutionId ?? null)}>{t("question_banks")}</Link>
      </p>
      <div className="grid2">
        <Field label={t("scope")}>
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            {scopes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("status")}>
          <select value={status} onChange={(e) => setStatus(e.target.value as TrackStatus | "")}>
            <option value="">—</option>
            {(["draft", "in_review", "published", "archived"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`status_${s}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {creating ? (
        <NewTrackForm institutionId={institutionId} onCancel={() => setCreating(false)} />
      ) : (
        <button onClick={() => setCreating(true)}>{t("new_track")}</button>
      )}
      <ErrorBox error={error} />
      {!data && !error && <Loading />}
      {data && (
        <ul className="list card" style={{ marginTop: "1rem" }}>
          {data.items.length === 0 && <li className="muted">{t("none")}</li>}
          {data.items.map((tr) => (
            <li key={tr.id} className="row">
              <Link href={`/studio/tracks/${tr.id}`}>{pick(tr.title, locale)}</Link>
              <Badge kind={tr.status}>{t(`status_${tr.status}`)}</Badge>
              <Badge>{t("revision", { n: tr.revision })}</Badge>
              {tr.origin !== "human" && <Badge kind="ai">{tr.origin}</Badge>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NewTrackForm({ institutionId, onCancel }: { institutionId?: string; onCancel: () => void }) {
  const { t } = useApp();
  const router = useRouter();
  const action = useAction();
  const [title, setTitle] = useState<LText>({ en: "" });
  const [summary, setSummary] = useState<LText>({ en: "" });
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState<TrackLevel>("beginner");
  const [languages, setLanguages] = useState<Locale[]>(["en"]);
  const [defaultAiMode, setAiMode] = useState<AiMode>("hints_only");

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          const track = await api<StaffTrack>("/tracks", {
            method: "POST",
            body: {
              ...(institutionId ? { institutionId } : {}),
              title: cleanLText(title),
              summary: cleanLText(summary),
              subject,
              level,
              languages,
              defaultAiMode,
            },
          });
          router.push(`/studio/tracks/${track.id}`);
        });
      }}
    >
      <h2 style={{ marginTop: 0 }}>{t("new_track")}</h2>
      <ErrorBox error={action.error} />
      <LTextInput label={t("title")} labelUr={t("title_ur")} value={title} onChange={setTitle} maxLength={200} />
      <LTextInput
        label={t("summary")}
        labelUr={t("summary_ur")}
        value={summary}
        onChange={setSummary}
        maxLength={2000}
        multiline
      />
      <TrackMetaFields
        subject={subject}
        setSubject={setSubject}
        level={level}
        setLevel={setLevel}
        languages={languages}
        setLanguages={setLanguages}
        aiMode={defaultAiMode}
        setAiMode={setAiMode}
      />
      <div className="row">
        <button disabled={action.busy}>{t("create")}</button>
        <button type="button" className="secondary" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
