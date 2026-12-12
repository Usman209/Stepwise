"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { ErrorBox, Field, Loading, useAction, useLoad } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { CohortDetail, CohortListItem, Page, TrackListItem } from "@/lib/types";

export default function TeachPage() {
  const { t, me } = useApp();
  if (me === undefined) return <Loading />;
  const staffOf = (me?.institutions ?? []).filter((i) => i.roles.some((r) => r === "teacher" || r === "inst_admin"));
  return (
    <section>
      <h1>{t("teach")}</h1>
      <p className="muted">{t("teach_intro")}</p>
      <p>
        <Link href="/teach/reviews">{t("review_queue")}</Link>
      </p>
      {staffOf.length === 0 && <p>{t("no_staff_institutions")}</p>}
      {staffOf.map((i) => (
        <InstitutionClasses key={i.institution.id} institutionId={i.institution.id} name={i.institution.name} />
      ))}
    </section>
  );
}

function InstitutionClasses({ institutionId, name }: { institutionId: string; name: string }) {
  const { t, locale } = useApp();
  const [creating, setCreating] = useState(false);
  const { data, error } = useLoad(
    (signal) => api<CohortListItem[]>(`/institutions/${institutionId}/cohorts`, { signal }),
    [institutionId],
  );
  return (
    <div className="card">
      <div className="row">
        <h2 style={{ margin: 0 }}>{name}</h2>
        <span className="spacer" />
        <button type="button" className="small secondary" onClick={() => setCreating((v) => !v)}>
          {creating ? t("cancel") : t("new_class")}
        </button>
      </div>
      {creating && <CreateClass institutionId={institutionId} />}
      <ErrorBox error={error} />
      {!data ? (
        !error && <Loading />
      ) : data.length === 0 ? (
        <p className="muted">{t("none")}</p>
      ) : (
        <ul className="list">
          {data.map((c) => (
            <li key={c.id} className="row">
              <Link href={`/teach/${c.id}`}>{c.name}</Link>
              <span className="muted">{pick(c.track.title, locale)}</span>
              <span className="spacer" />
              <span className="muted">
                {t("learners_n", { n: c.learners })} · {t("groups_n", { n: c.groups })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateClass({ institutionId }: { institutionId: string }) {
  const { t, locale } = useApp();
  const router = useRouter();
  const action = useAction();
  const [name, setName] = useState("");
  const [trackId, setTrackId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [min, setMin] = useState(3);
  const [max, setMax] = useState(5);
  const tracks = useLoad((signal) => api<Page<TrackListItem>>(`/tracks${qs({ limit: 50 })}`, { signal }), []);
  // A class can run the platform catalog or this institution's own tracks.
  const usable = (tracks.data?.items ?? []).filter((x) => x.institutionId === null || x.institutionId === institutionId);

  return (
    <form
      style={{ marginTop: "1rem" }}
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          const c = await api<CohortDetail>("/cohorts", {
            method: "POST",
            body: {
              institutionId,
              trackId,
              name,
              groupSizeMin: min,
              groupSizeMax: max,
              ...(startDate ? { startDate } : {}),
            },
          });
          router.push(`/teach/${c.id}`);
        });
      }}
    >
      <ErrorBox error={action.error ?? tracks.error} />
      <Field label={t("class_name")}>
        <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t("track")}>
        <select required value={trackId} onChange={(e) => setTrackId(e.target.value)}>
          <option value="" />
          {usable.map((x) => (
            <option key={x.id} value={x.id}>
              {pick(x.title, locale)} (r{x.revision})
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("start_date")}>
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </Field>
      <div className="row">
        <Field label={t("group_min")}>
          <input type="number" min={2} max={8} value={min} onChange={(e) => setMin(Number(e.target.value))} />
        </Field>
        <Field label={t("group_max")}>
          <input type="number" min={2} max={10} value={max} onChange={(e) => setMax(Number(e.target.value))} />
        </Field>
      </div>
      <button disabled={action.busy}>{t("create")}</button>
    </form>
  );
}
