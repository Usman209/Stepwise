"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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

const PLATFORM = "platform";

export default function StudioPage() {
  const { t, me } = useApp();
  if (me === undefined) return <Loading />;
  if (me === null) return <p className="alert error">{t("err_session")}</p>;

  const scopes = [
    ...me.institutions
      .filter((i) => i.roles.some((r) => r !== "learner"))
      .map((i) => ({ id: i.institution.id, name: i.institution.name })),
    ...(me.isPlatformAdmin ? [{ id: PLATFORM, name: t("platform_catalog") }] : []),
  ];
  if (!scopes.length) return <p className="alert error">{t("err_forbidden")}</p>;
  return <Studio scopes={scopes} />;
}

function Studio({ scopes }: { scopes: { id: string; name: string }[] }) {
  const { t, locale } = useApp();
  const [scope, setScope] = useState(scopes[0].id);
  const [status, setStatus] = useState<TrackStatus | "">("");
  const [creating, setCreating] = useState(false);
  const institutionId = scope === PLATFORM ? undefined : scope;
  const { data, error } = useLoad(
    (signal) => api<Page<TrackListItem>>(`/tracks/manage${qs({ institutionId, status, limit: 100 })}`, { signal }),
    [scope, status],
  );

  return (
    <section>
      <h1>{t("studio")}</h1>
      <p className="muted">{t("studio_intro")}</p>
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
