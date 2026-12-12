"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { ProgressBar } from "@/components/progress";
import { Badge, ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { EnrollmentSummary } from "@/lib/types";

export default function MyLearningPage() {
  const { t, locale } = useApp();
  const { data, error } = useLoad((signal) => api<EnrollmentSummary[]>("/me/enrollments", { signal }), []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <section>
      <h1>{t("my_learning")}</h1>
      <p className="row">
        <Link className="button small secondary" href="/join">
          {t("join_class")}
        </Link>
        <Link className="button small secondary" href="/reviews">
          {t("peer_reviews")}
        </Link>
      </p>
      {data.length === 0 && (
        <p>
          {t("none")} <Link href="/tracks">{t("nav_catalog")}</Link>
        </p>
      )}
      {data.map((e) => (
        <article key={e.id} className="card">
          <h2 style={{ marginTop: 0 }}>
            <Link href={`/learn/${e.id}`}>{pick(e.track.title, locale)}</Link>
          </h2>
          <ProgressBar passed={e.progress.passed} total={e.progress.total} />
          <div className="row">
            <span className="muted">{t("progress_of", { passed: e.progress.passed, total: e.progress.total })}</span>
            {e.status === "completed" && <Badge kind="ok">{t("completed")}</Badge>}
            <span className="spacer" />
            {e.progress.currentStepId && (
              <Link className="button small" href={`/learn/${e.id}/${e.progress.currentStepId}`}>
                {t("continue")}
              </Link>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
