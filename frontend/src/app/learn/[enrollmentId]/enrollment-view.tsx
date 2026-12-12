"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { ProgressBar } from "@/components/progress";
import { Badge, ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { EnrollmentDetail } from "@/lib/types";

export function EnrollmentView({ enrollmentId }: { enrollmentId: string }) {
  const { t, locale } = useApp();
  const { data, error } = useLoad(
    (signal) => api<EnrollmentDetail>(`/enrollments/${encodeURIComponent(enrollmentId)}`, { signal }),
    [enrollmentId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  return (
    <section>
      <Link href="/learn">← {t("my_learning")}</Link>
      <h1>{pick(data.track.title, locale)}</h1>
      <ProgressBar passed={data.progress.passed} total={data.progress.total} />
      <div className="row">
        <span className="muted">{t("progress_of", { passed: data.progress.passed, total: data.progress.total })}</span>
        {data.status === "completed" && <Badge kind="ok">{t("completed")}</Badge>}
        <span className="spacer" />
        {data.progress.currentStepId && (
          <Link className="button" href={`/learn/${data.id}/${data.progress.currentStepId}`}>
            {t("continue")}
          </Link>
        )}
      </div>
      {data.projects.map((p, i) => (
        <div key={p.id} className="card" style={{ marginTop: "1rem" }}>
          <h2 style={{ marginTop: 0 }}>
            {i + 1}. {pick(p.title, locale)}
          </h2>
          <p className="muted">{pick(p.goal, locale)}</p>
          <ul className="steps-list">
            {p.steps.map((s) => (
              <li key={s.id}>
                <span className={`state-dot ${s.state}`} aria-hidden />
                {s.state === "locked" ? (
                  <span className="muted">{pick(s.title, locale)}</span>
                ) : (
                  <Link href={`/learn/${data.id}/${s.id}`}>{pick(s.title, locale)}</Link>
                )}
                <span className="spacer" />
                <Badge kind={s.state === "passed" ? "ok" : undefined}>{t(`state_${s.state}`)}</Badge>
                <Badge>{t(`check_${s.checkType}`)}</Badge>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
