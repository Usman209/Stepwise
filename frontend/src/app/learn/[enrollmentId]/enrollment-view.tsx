"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { ProgressBar } from "@/components/progress";
import { Badge, ErrorBox, Loading, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { Certificate, EnrollmentDetail, LearnerAssessment } from "@/lib/types";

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
      {data.cohort && <p className="muted">{data.cohort.name}</p>}
      {data.group && <GroupCard detail={data} />}
      <TestsCard enrollmentId={data.id} />
      {data.status === "completed" && <CertificateCard enrollmentId={data.id} />}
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

function GroupCard({ detail }: { detail: EnrollmentDetail }) {
  const { t } = useApp();
  const g = detail.group!;
  const projectNo = new Map(detail.projects.map((p, i) => [p.id, i + 1]));
  return (
    <div className="card" style={{ marginTop: "1rem" }}>
      <div className="row">
        <strong>
          {t("your_group")}: {g.name}
        </strong>
        <span className="spacer" />
        {g.externalChatUrl && (
          <a className="button small secondary" href={g.externalChatUrl} target="_blank" rel="noopener noreferrer nofollow">
            {t("open_chat")}
          </a>
        )}
      </div>
      <p className="muted">{g.members.map((m) => (m.me ? `${m.displayName} ✓` : m.displayName)).join(" · ")}</p>
      {g.myRoles.map((r) => (
        <Badge key={r.projectId}>{t("your_role", { n: projectNo.get(r.projectId) ?? "?", role: t(`role_${r.role}`) })}</Badge>
      ))}
    </div>
  );
}

function TestsCard({ enrollmentId }: { enrollmentId: string }) {
  const { t, locale } = useApp();
  const { data } = useLoad(
    (signal) => api<LearnerAssessment[]>(`/enrollments/${enrollmentId}/assessments`, { signal }),
    [enrollmentId],
  );
  if (!data?.length) return null;
  return (
    <div className="card" style={{ marginTop: "1rem" }}>
      <strong>{t("tests")}</strong>
      <ul className="list">
        {data.map((a) => (
          <li key={a.kind} className="row">
            <span>{pick(a.title, locale)}</span>
            <span className="muted">{t("time_limit", { n: a.timeLimitMin })}</span>
            <span className="spacer" />
            {a.status === "submitted" ? (
              <Badge kind="ok">{t("test_done", { score: Math.round((a.attempt?.score ?? 0) * 100) })}</Badge>
            ) : a.status === "locked" ? (
              <span className="muted">
                {a.opensAt ? t("test_opens", { date: new Date(a.opensAt).toLocaleDateString() }) : t("test_locked")}
              </span>
            ) : (
              <Link className="button small" href={`/learn/${enrollmentId}/test/${a.kind}`}>
                {a.status === "in_progress" ? t("test_resume") : t("test_open")}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CertificateCard({ enrollmentId }: { enrollmentId: string }) {
  const { t } = useApp();
  const action = useAction();
  const { data, setData } = useLoad(
    (signal) => api<Certificate | null>(`/enrollments/${enrollmentId}/certificate`, { signal }),
    [enrollmentId],
  );
  const href = data ? `/certificates/${data.publicId}` : null;
  return (
    <div className="card" style={{ marginTop: "1rem" }}>
      <div className="row">
        <strong>{t("certificate")}</strong>
        <span className="spacer" />
        {href ? (
          <Link className="button small" href={href}>
            {t("view_certificate")}
          </Link>
        ) : (
          <button
            type="button"
            className="small"
            disabled={action.busy || data === undefined}
            onClick={() =>
              void action.run(async () =>
                setData(await api<Certificate>(`/enrollments/${enrollmentId}/certificate`, { method: "POST" })),
              )
            }
          >
            {t("get_certificate")}
          </button>
        )}
      </div>
      {href && (
        <p className="muted" dir="ltr">
          {t("share_link")}: {typeof window === "undefined" ? href : `${window.location.origin}${href}`}
        </p>
      )}
      <ErrorBox error={action.error} />
    </div>
  );
}
