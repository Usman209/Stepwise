"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { ReviewCard } from "@/components/review-card";
import { Badge, ErrorBox, Field, Loading, useAction, useLoad } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type {
  AiMode,
  AssessmentKind,
  CohortDetail,
  CohortGroup,
  LearningGain,
  ProgressMatrix,
  ReteachSuggestion,
  ReviewItem,
  StaffAssessment,
  StuckItem,
} from "@/lib/types";

const TABS = ["progress", "attention", "reviews", "groups", "ai", "tests", "gain"] as const;
type Tab = (typeof TABS)[number];

export function CohortView({ cohortId }: { cohortId: string }) {
  const { t, locale } = useApp();
  const [tab, setTab] = useState<Tab>("progress");
  const { data, error, reload } = useLoad(
    (signal) => api<CohortDetail>(`/cohorts/${encodeURIComponent(cohortId)}`, { signal }),
    [cohortId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  return (
    <section>
      <Link href="/teach">← {t("teach")}</Link>
      <h1>{data.name}</h1>
      <p className="muted">
        {pick(data.track.title, locale)} · r{data.track.revision} · {t("learners_n", { n: data.learners })} ·{" "}
        {t("group_size", { min: data.groupSizeMin, max: data.groupSizeMax })}
      </p>
      <JoinCode cohort={data} onChange={reload} />
      <nav className="tabs" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "small" : "small secondary"}
            onClick={() => setTab(k)}
          >
            {t(`tab_${k}`)}
          </button>
        ))}
      </nav>
      {tab === "progress" && <ProgressTab cohortId={cohortId} />}
      {tab === "attention" && <AttentionTab cohortId={cohortId} />}
      {tab === "reviews" && <ReviewsTab cohortId={cohortId} />}
      {tab === "groups" && <GroupsTab cohort={data} />}
      {tab === "ai" && <AiTab cohort={data} onChange={reload} />}
      {tab === "tests" && <TestsTab trackId={data.track.id} />}
      {tab === "gain" && <GainTab cohortId={cohortId} />}
    </section>
  );
}

function JoinCode({ cohort, onChange }: { cohort: CohortDetail; onChange: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const date = (s: string) => new Date(s).toLocaleDateString();
  return (
    <div className="card">
      <div className="row">
        <strong>{t("join_code")}</strong>
        {code ? (
          <code className="join-code" dir="ltr">
            {code.code}
          </code>
        ) : (
          <span className="muted">
            {cohort.joinCodeActive && cohort.joinCodeExpiresAt
              ? t("join_code_active", { date: date(cohort.joinCodeExpiresAt) })
              : t("join_code_none")}
          </span>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="small secondary"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              setCode(await api(`/cohorts/${cohort.id}/join-code`, { method: "POST", body: {} }));
              onChange();
            })
          }
        >
          {t("join_code_new")}
        </button>
      </div>
      {code && (
        <p className="muted">
          {t("join_code_once")} {t("join_code_expires", { date: date(code.expiresAt) })}
        </p>
      )}
      <ErrorBox error={action.error} />
    </div>
  );
}

function ProgressTab({ cohortId }: { cohortId: string }) {
  const { t, locale } = useApp();
  const { data, error } = useLoad((signal) => api<ProgressMatrix>(`/cohorts/${cohortId}/progress`, { signal }), [cohortId]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (data.learners.length === 0) return <p className="muted">{t("none")}</p>;
  return (
    <div className="table-wrap">
      <table className="matrix">
        <thead>
          <tr>
            <th />
            {data.steps.map((s) => (
              <th key={s.id} title={pick(s.title, locale)}>
                {s.sequence}
              </th>
            ))}
            <th>✓</th>
          </tr>
        </thead>
        <tbody>
          {data.learners.map((l) => (
            <tr key={l.enrollmentId}>
              <th scope="row">
                <Link href={`/teach/${cohortId}/learners/${l.enrollmentId}`}>{l.displayName}</Link>
                {l.group && <div className="muted small-text">{l.group.name}</div>}
              </th>
              {data.steps.map((s, i) => (
                <td key={s.id} title={t(`state_${l.states[i] ?? "locked"}`)}>
                  <span className={`state-dot ${l.states[i] ?? "locked"}`} />
                </td>
              ))}
              <td>
                {l.passed}/{data.steps.length}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AttentionTab({ cohortId }: { cohortId: string }) {
  const { t, locale } = useApp();
  const { data, error } = useLoad((signal) => api<StuckItem[]>(`/cohorts/${cohortId}/dashboard/stuck`, { signal }), [cohortId]);
  return (
    <>
      <p className="muted">{t("needs_attention_intro")}</p>
      <ErrorBox error={error} />
      {!data ? (
        !error && <Loading />
      ) : data.length === 0 ? (
        <p>{t("nobody_stuck")}</p>
      ) : (
        <ul className="list">
          {data.map((s) => (
            <li key={`${s.enrollmentId}-${s.step.id}`}>
              <div className="row">
                <strong>{s.displayName}</strong>
                <span className="muted">
                  {s.step.sequence}. {pick(s.step.title, locale)}
                </span>
                <span className="spacer" />
                <Link href={`/teach/${cohortId}/learners/${s.enrollmentId}`}>{t("view_evidence")}</Link>
              </div>
              <div className="row">
                {s.reasons.map((r) => (
                  <Badge key={r}>{t(`reason_${r}`)}</Badge>
                ))}
                <span className="muted">
                  {t("attempts_n", { n: s.attempts })} · {t("hints_n", { n: s.hintsUsed })} · {t("failed_n", { n: s.failedChecks })}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Reteach cohortId={cohortId} />
    </>
  );
}

function Reteach({ cohortId }: { cohortId: string }) {
  const { t, locale } = useApp();
  const action = useAction();
  const [note, setNote] = useState<string | null>(null);
  const { data, error, reload } = useLoad(
    (signal) => api<ReteachSuggestion[]>(`/cohorts/${cohortId}/reteach-suggestions`, { signal }),
    [cohortId],
  );
  const decide = (id: string, status: "approved" | "dismissed") =>
    void action.run(async () => {
      await api(`/reteach-suggestions/${id}`, { method: "PATCH", body: { status } });
      reload();
    });
  return (
    <div className="card" style={{ marginTop: "1rem" }}>
      <h2 style={{ marginTop: 0 }}>{t("reteach")}</h2>
      <p className="muted">{t("reteach_intro")}</p>
      <div className="row">
        <button
          type="button"
          className="small"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              const r = await api<{ queued: boolean }>(`/cohorts/${cohortId}/reteach-suggestions`, { method: "POST" });
              setNote(r.queued ? t("reteach_queued") : t("reteach_nothing"));
            })
          }
        >
          {t("reteach_ask")}
        </button>
        <button type="button" className="small secondary" onClick={reload}>
          {t("refresh")}
        </button>
        {note && <span className="muted">{note}</span>}
      </div>
      <ErrorBox error={action.error ?? error} />
      {data?.map((s) => (
        <div key={s.id} className="alert info">
          <div className="row">
            <strong>{s.stepTitle ? pick(s.stepTitle, locale) : s.stepId}</strong>
            <span className="muted">{t("reteach_learners", { n: s.learnerCount })}</span>
            <span className="spacer" />
            <Badge kind={s.status === "approved" ? "ok" : s.status === "proposed" ? "ai" : undefined}>{s.status}</Badge>
          </div>
          <p className="prewrap">{s.suggestion}</p>
          {s.status === "proposed" && (
            <div className="row">
              <button type="button" className="small" disabled={action.busy} onClick={() => decide(s.id, "approved")}>
                {t("approve")}
              </button>
              <button type="button" className="small secondary" disabled={action.busy} onClick={() => decide(s.id, "dismissed")}>
                {t("dismiss")}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ReviewsTab({ cohortId }: { cohortId: string }) {
  const { t } = useApp();
  const { data, error, reload } = useLoad(
    (signal) => api<ReviewItem[]>(`/submissions${qs({ cohortId })}`, { signal }),
    [cohortId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (data.length === 0) return <p>{t("review_empty")}</p>;
  return (
    <>
      {data.map((r) => (
        <ReviewCard key={r.id} item={r} onDone={reload} />
      ))}
    </>
  );
}

function GroupsTab({ cohort }: { cohort: CohortDetail }) {
  const { t } = useApp();
  const action = useAction();
  const { data, error, setData } = useLoad(
    (signal) => api<CohortGroup[]>(`/cohorts/${cohort.id}/groups`, { signal }),
    [cohort.id],
  );
  const projectIndex = new Map(cohort.track.projects.map((p, i) => [p.id, i + 1]));
  const call = (path: string, method: string, body?: Record<string, unknown>) =>
    void action.run(async () => setData(await api<CohortGroup[]>(path, { method, body })));

  return (
    <>
      <div className="row">
        <button
          type="button"
          className="small"
          disabled={action.busy}
          onClick={() => {
            if (!data?.length || confirm(t("auto_assign_confirm"))) call(`/cohorts/${cohort.id}/groups/auto-assign`, "POST");
          }}
        >
          {t("auto_assign")}
        </button>
        <button
          type="button"
          className="small secondary"
          disabled={action.busy || !data?.length}
          onClick={() => call(`/cohorts/${cohort.id}/groups/rotate-roles`, "POST")}
        >
          {t("rotate_roles")}
        </button>
      </div>
      <ErrorBox error={action.error ?? error} />
      {!data ? (
        !error && <Loading />
      ) : data.length === 0 ? (
        <p className="muted">{t("no_groups")}</p>
      ) : (
        data.map((g) => (
          <div key={g.id} className="card" style={{ marginTop: "0.75rem" }}>
            <GroupMeta group={g} onSave={(body) => call(`/groups/${g.id}`, "PATCH", body)} busy={action.busy} />
            <ul className="list">
              {g.members.map((m) => (
                <li key={m.enrollmentId} className="row">
                  <span>{m.user.displayName}</span>
                  {g.roles
                    .filter((r) => r.enrollmentId === m.enrollmentId)
                    .map((r) => (
                      <Badge key={r.projectId}>
                        P{projectIndex.get(r.projectId)}: {t(`role_${r.role}`)}
                      </Badge>
                    ))}
                  <span className="spacer" />
                  <select
                    aria-label={t("move_to")}
                    value=""
                    disabled={action.busy}
                    onChange={(e) => e.target.value && call(`/groups/${e.target.value}/members/${m.enrollmentId}`, "PUT")}
                  >
                    <option value="">{t("move_to")}</option>
                    {data
                      .filter((o) => o.id !== g.id)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                  </select>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </>
  );
}

function GroupMeta({
  group,
  onSave,
  busy,
}: {
  group: CohortGroup;
  onSave: (body: Record<string, unknown>) => void;
  busy: boolean;
}) {
  const { t } = useApp();
  const [name, setName] = useState(group.name);
  const [chat, setChat] = useState(group.externalChatUrl ?? "");
  const dirty = name !== group.name || chat !== (group.externalChatUrl ?? "");
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name, externalChatUrl: chat.trim() });
      }}
    >
      <Field label={t("group_name")}>
        <input required minLength={1} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t("chat_link")}>
        <input type="url" dir="ltr" pattern="https://.*" maxLength={500} value={chat} onChange={(e) => setChat(e.target.value)} />
      </Field>
      <button className="small" disabled={busy || !dirty}>
        {t("save")}
      </button>
    </form>
  );
}

function AiTab({ cohort, onChange }: { cohort: CohortDetail; onChange: () => void }) {
  const { t, locale } = useApp();
  const action = useAction();
  const set = (stepId: string, mode: AiMode | null) =>
    void action.run(async () => {
      await api(`/cohorts/${cohort.id}/ai-mode-overrides`, { method: "PUT", body: { overrides: { [stepId]: mode } } });
      onChange();
    });
  return (
    <>
      <p className="muted">{t("ai_overrides_intro")}</p>
      <ErrorBox error={action.error} />
      {cohort.track.projects.map((p, pi) => (
        <div key={p.id} className="card">
          <h3 style={{ marginTop: 0 }}>
            {pi + 1}. {pick(p.title, locale)}
          </h3>
          <ul className="list">
            {p.steps.map((s) => {
              const base = s.aiMode ?? cohort.track.defaultAiMode;
              return (
                <li key={s.id} className="row">
                  <span>{pick(s.title, locale)}</span>
                  <span className="spacer" />
                  {s.checkType === "no_ai_test" ? (
                    <Badge>{t("no_ai_badge")}</Badge>
                  ) : (
                    <select
                      value={cohort.aiModeOverrides[s.id] ?? ""}
                      disabled={action.busy}
                      onChange={(e) => set(s.id, (e.target.value || null) as AiMode | null)}
                    >
                      <option value="">{t("ai_default", { mode: t(`ai_${base}`) })}</option>
                      <option value="no_ai">{t("ai_no_ai")}</option>
                      <option value="hints_only">{t("ai_hints_only")}</option>
                      <option value="full_ai">{t("ai_full_ai")}</option>
                    </select>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

function TestsTab({ trackId }: { trackId: string }) {
  const { t } = useApp();
  const { data, error, reload } = useLoad(
    (signal) => api<StaffAssessment[]>(`/tracks/${trackId}/assessments`, { signal }),
    [trackId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <p className="muted">{t("tests_intro")}</p>
      {(["pre", "post"] as const).map((k) => (
        <AssessmentEditor
          key={`${k}-${data.find((a) => a.kind === k)?.id ?? "new"}`}
          trackId={trackId}
          kind={k}
          existing={data.find((a) => a.kind === k)}
          onSaved={reload}
        />
      ))}
    </>
  );
}

type Draft = { prompt: string; options: string[]; correct: number[] };

function AssessmentEditor({
  trackId,
  kind,
  existing,
  onSaved,
}: {
  trackId: string;
  kind: AssessmentKind;
  existing?: StaffAssessment;
  onSaved: () => void;
}) {
  const { t } = useApp();
  const action = useAction();
  const [title, setTitle] = useState(existing?.title.en ?? (kind === "pre" ? "Pre-test" : "Post-test"));
  const [timeLimit, setTimeLimit] = useState(existing?.timeLimitMin ?? 20);
  const [delay, setDelay] = useState(existing?.delayDays ?? 7);
  const [qs_, setQs] = useState<Draft[]>(
    existing?.questions.map((q) => ({ prompt: q.prompt.en, options: q.options.map((o) => o.en), correct: q.correct })) ?? [
      { prompt: "", options: ["", ""], correct: [0] },
    ],
  );
  const update = (i: number, q: Partial<Draft>) => setQs((xs) => xs.map((x, j) => (j === i ? { ...x, ...q } : x)));

  return (
    <details className="card" open={!existing}>
      <summary>{t(kind === "pre" ? "test_pre" : "test_post")}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api(`/tracks/${trackId}/assessments/${kind}`, {
              method: "PUT",
              body: {
                title: { en: title },
                timeLimitMin: timeLimit,
                ...(kind === "post" ? { delayDays: delay } : {}),
                questions: qs_.map((q) => ({
                  prompt: { en: q.prompt },
                  options: q.options.map((o) => ({ en: o })),
                  correct: q.correct,
                })),
              },
            });
            onSaved();
          });
        }}
      >
        <ErrorBox error={action.error} />
        <Field label={t("title")}>
          <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="row">
          <Field label={t("time_limit_min")}>
            <input type="number" min={1} max={120} value={timeLimit} onChange={(e) => setTimeLimit(Number(e.target.value))} />
          </Field>
          {kind === "post" && (
            <Field label={t("delay_days")}>
              <input type="number" min={0} max={90} value={delay} onChange={(e) => setDelay(Number(e.target.value))} />
            </Field>
          )}
        </div>
        {qs_.map((q, i) => (
          <fieldset key={i}>
            <legend>{t("question", { n: i + 1 })}</legend>
            <Field label={t("question", { n: i + 1 })}>
              <textarea required maxLength={2000} value={q.prompt} onChange={(e) => update(i, { prompt: e.target.value })} />
            </Field>
            {q.options.map((o, oi) => (
              <div key={oi} className="option">
                <input
                  type="checkbox"
                  aria-label={t("correct")}
                  checked={q.correct.includes(oi)}
                  onChange={(e) =>
                    update(i, {
                      correct: e.target.checked ? [...q.correct, oi].sort() : q.correct.filter((c) => c !== oi),
                    })
                  }
                />
                <input
                  required
                  maxLength={200}
                  placeholder={t("option", { n: oi + 1 })}
                  value={o}
                  onChange={(e) => update(i, { options: q.options.map((x, j) => (j === oi ? e.target.value : x)) })}
                />
              </div>
            ))}
            <div className="row">
              {q.options.length < 6 && (
                <button type="button" className="small secondary" onClick={() => update(i, { options: [...q.options, ""] })}>
                  {t("add_option")}
                </button>
              )}
              {qs_.length > 1 && (
                <button type="button" className="small danger" onClick={() => setQs((xs) => xs.filter((_, j) => j !== i))}>
                  {t("remove")}
                </button>
              )}
            </div>
          </fieldset>
        ))}
        <div className="row">
          {qs_.length < 20 && (
            <button
              type="button"
              className="small secondary"
              onClick={() => setQs((xs) => [...xs, { prompt: "", options: ["", ""], correct: [0] }])}
            >
              {t("add_question")}
            </button>
          )}
          <span className="spacer" />
          <button disabled={action.busy || qs_.some((q) => q.correct.length === 0)}>{t("save")}</button>
        </div>
      </form>
    </details>
  );
}

function GainTab({ cohortId }: { cohortId: string }) {
  const { t } = useApp();
  const { data, error } = useLoad((signal) => api<LearningGain>(`/cohorts/${cohortId}/learning-gain`, { signal }), [cohortId]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  return (
    <div className="card">
      <p className="muted">{t("gain_intro")}</p>
      <dl className="stats">
        <div>
          <dt>{t("gain_avg")}</dt>
          <dd>{data.avgNormalizedGain === null ? "—" : data.avgNormalizedGain.toFixed(2)}</dd>
        </div>
        <div>
          <dt>{t("gain_pre")}</dt>
          <dd>{pct(data.avgPre)}</dd>
        </div>
        <div>
          <dt>{t("gain_post")}</dt>
          <dd>{pct(data.avgPost)}</dd>
        </div>
      </dl>
      <p>{t("gain_counts", { both: data.withBoth, n: data.learners, pre: data.withPre })}</p>
      {data.lateSubmissions > 0 && <p className="muted">{t("gain_late", { n: data.lateSubmissions })}</p>}
    </div>
  );
}
