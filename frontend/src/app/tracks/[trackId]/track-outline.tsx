"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { Badge, ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { OutlineTrack, StaffTrack } from "@/lib/types";

/** Learner-facing outline. Staff get the full view from the API; they can open it in Studio. */
export function TrackOutline({ trackId }: { trackId: string }) {
  const { t, locale } = useApp();
  const { data, error } = useLoad(
    (signal) => api<OutlineTrack | StaffTrack>(`/tracks/${encodeURIComponent(trackId)}`, { signal }),
    [trackId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  return (
    <section>
      <Link href="/tracks">← {t("catalog")}</Link>
      <h1>{pick(data.title, locale)}</h1>
      <p>{pick(data.summary, locale)}</p>
      <div className="row">
        <Badge>{t(`level_${data.level}`)}</Badge>
        <Badge>{data.subject}</Badge>
        <Badge>{t(`ai_${data.defaultAiMode}`)}</Badge>
        {data.view === "staff" && (
          <Link className="button small secondary" href={`/studio/tracks/${data.id}`}>
            {t("studio")}
          </Link>
        )}
      </div>
      <p className="alert info">{t("enroll_soon")}</p>
      <h2>{t("projects")}</h2>
      {data.projects.map((p, i) => (
        <div key={p.id} className="card">
          <h3 style={{ marginTop: 0 }}>
            {i + 1}. {pick(p.title, locale)}
          </h3>
          <p className="muted">{pick(p.goal, locale)}</p>
          <ol>
            {p.steps.map((s) => (
              <li key={s.id}>
                {pick(s.title, locale)}{" "}
                <span className="row" style={{ display: "inline-flex" }}>
                  <Badge>{t(`tool_${s.toolLevel}`)}</Badge>
                  <Badge>{t(`check_${s.checkType}`)}</Badge>
                  {s.estimatedMinutes && <Badge>{t("minutes", { n: s.estimatedMinutes })}</Badge>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
