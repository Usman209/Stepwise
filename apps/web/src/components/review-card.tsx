"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { ReviewItem } from "@/lib/types";
import { useApp } from "./app-provider";
import { Badge, ErrorBox, Field, useAction } from "./ui";

/** One submission with its rubric, the learner's process counts, and the approve / request-changes form. */
export function ReviewCard({ item, onDone }: { item: ReviewItem; onDone: () => void }) {
  const { t, locale } = useApp();
  const action = useAction();
  const [feedback, setFeedback] = useState("");

  const decide = (decision: "approved" | "changes_requested") =>
    void action.run(async () => {
      await api(`/submissions/${item.id}/reviews`, { method: "POST", body: { decision, feedback } });
      onDone();
    });

  return (
    <article className="card">
      <div className="row">
        <strong>{item.learner.displayName}</strong>
        <span className="muted">
          {pick(item.track.title, locale)} · {pick(item.step.title, locale)}
        </span>
        <span className="spacer" />
        <Badge kind={item.status === "approved" ? "ok" : undefined}>{t(`status_${item.status}`)}</Badge>
      </div>
      {item.step.prompt && <p className="prewrap">{pick(item.step.prompt, locale)}</p>}
      {item.step.rubric && item.step.rubric.length > 0 && (
        <details open>
          <summary>{t("rubric")}</summary>
          <ul>
            {item.step.rubric.map((r, i) => (
              <li key={i}>{pick(r, locale)}</li>
            ))}
          </ul>
        </details>
      )}
      <blockquote className="prewrap">{item.body}</blockquote>
      {item.url && (
        <p>
          <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">
            {item.url}
          </a>
        </p>
      )}
      <p className="muted">
        {t("attempts_n", { n: item.process.attempts })} · {t("hints_n", { n: item.process.hintsUsed })}
        {item.elapsedSec !== null && <> · {t("elapsed", { min: Math.ceil(item.elapsedSec / 60) })}</>}
      </p>
      {item.reviews.map((r) => (
        <p key={r.id} className="alert info prewrap">
          <strong>
            {t(`reviewer_${r.reviewerType}`)} · {t(`status_${r.decision}`)}
          </strong>
          {"\n"}
          {r.feedback}
        </p>
      ))}
      {item.status === "pending" && (
        <form onSubmit={(e) => e.preventDefault()}>
          <ErrorBox error={action.error} />
          <Field label={t("feedback")} hint={t("feedback_hint")}>
            <textarea required minLength={3} maxLength={4000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          </Field>
          <div className="row">
            <button type="button" disabled={action.busy || feedback.trim().length < 3} onClick={() => decide("approved")}>
              {t("approve")}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={action.busy || feedback.trim().length < 3}
              onClick={() => decide("changes_requested")}
            >
              {t("request_changes")}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
