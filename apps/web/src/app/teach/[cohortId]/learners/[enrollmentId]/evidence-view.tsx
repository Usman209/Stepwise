"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { Badge, ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { LearnerEvidence } from "@/lib/types";

const when = (s: string) => new Date(s).toLocaleString();

/** What the learner did, step by step: attempts, hints, mentor chat, checks, submissions. No verdicts. */
export function EvidenceView({ cohortId, enrollmentId }: { cohortId: string; enrollmentId: string }) {
  const { t, locale } = useApp();
  const { data, error } = useLoad(
    (signal) => api<LearnerEvidence>(`/cohorts/${cohortId}/learners/${enrollmentId}/evidence`, { signal }),
    [cohortId, enrollmentId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <section>
      <Link href={`/teach/${cohortId}`}>← {t("back")}</Link>
      <h1>
        {data.user.displayName} · {t("evidence_title")}
      </h1>
      <p className="muted">{t("evidence_audit")}</p>
      {data.assessments.length > 0 && (
        <p>
          {data.assessments.map((a) => (
            <Badge key={a.assessment.kind}>
              {t(a.assessment.kind === "pre" ? "test_pre" : "test_post")}:{" "}
              {a.score === null ? "—" : `${Math.round(a.score * 100)}%`}
            </Badge>
          ))}
        </p>
      )}
      {data.steps.map((s) => (
        <details key={s.step.id} className="card" open={s.state !== "passed"}>
          <summary>
            {s.sequence}. {pick(s.step.title, locale)} <Badge kind={s.state === "passed" ? "ok" : undefined}>{t(`state_${s.state}`)}</Badge>
          </summary>
          <p className="muted">
            {t("attempts_n", { n: s.attemptCount })} · {t("hints_n", { n: s.hintsUsed })} · {t("failed_n", { n: s.failedChecks })}
          </p>
          {s.attempts.map((a, i) => (
            <div key={i} className="alert info">
              <small className="muted">{when(a.createdAt)}</small>
              <p className="prewrap">{a.description}</p>
              {a.artifacts.output && <pre className="prewrap">{a.artifacts.output}</pre>}
            </div>
          ))}
          {s.hints.length > 0 && (
            <ul>
              {s.hints.map((h, i) => (
                <li key={i}>
                  {t("hint_level", { n: h.level })} ({h.source}) · {when(h.createdAt)}
                  {h.learnerQuestion && <span className="muted"> — {h.learnerQuestion}</span>}
                </li>
              ))}
            </ul>
          )}
          {s.aiMessages.length > 0 && (
            <details>
              <summary>
                {t("mentor_messages")} ({s.aiMessages.length})
              </summary>
              <div className="chat">
                {s.aiMessages.map((m, i) => (
                  <div key={i} className={`bubble ${m.role}`}>
                    {m.content}
                  </div>
                ))}
              </div>
            </details>
          )}
          {s.checkRuns.length > 0 && (
            <p>
              {t("check_runs")}:{" "}
              {s.checkRuns.map((c, i) => (
                <Badge key={i} kind={c.status === "passed" ? "ok" : undefined}>
                  {c.status}
                </Badge>
              ))}
            </p>
          )}
          {s.submissions.map((sub) => (
            <div key={sub.id} className="alert info">
              <div className="row">
                <strong>{t(`status_${sub.status}` as "status_pending")}</strong>
                <small className="muted">{when(sub.createdAt)}</small>
                {sub.elapsedSec !== null && <span className="muted">{t("elapsed", { min: Math.ceil(sub.elapsedSec / 60) })}</span>}
              </div>
              <p className="prewrap">{sub.body}</p>
              {sub.url && (
                <a href={sub.url} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">
                  {sub.url}
                </a>
              )}
              {sub.reviews.map((r, i) => (
                <p key={i} className="prewrap muted">
                  {r.reviewerType}: {r.feedback}
                </p>
              ))}
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}
