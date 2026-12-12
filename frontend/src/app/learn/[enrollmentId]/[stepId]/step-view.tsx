"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/app-provider";
import { formatLeft, useTimeLeft } from "@/components/countdown";
import { Badge, ErrorBox, Field, Loading, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type {
  ChatMessage,
  CheckRun,
  EvidenceCheck,
  GithubCheck,
  LearnerStepView,
  QuizCheck,
  UrlCheck,
} from "@/lib/types";

type Unlocked = Extract<LearnerStepView["step"], { locked: false }>;

export function StepView({ enrollmentId, stepId }: { enrollmentId: string; stepId: string }) {
  const { t, locale } = useApp();
  const base = `/enrollments/${encodeURIComponent(enrollmentId)}/steps/${encodeURIComponent(stepId)}`;
  const { data, error, reload } = useLoad((signal) => api<LearnerStepView>(base, { signal }), [base]);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const { step, progress } = data;

  return (
    <section>
      <Link href={`/learn/${enrollmentId}`}>← {t("my_learning")}</Link>
      <p className="muted" style={{ marginBottom: 0 }}>
        {t("step_of", { n: data.position.sequence, total: data.position.total })}
      </p>
      <h1 style={{ marginTop: 0 }}>{pick(step.title, locale)}</h1>
      <div className="row">
        <Badge kind={progress.state === "passed" ? "ok" : undefined}>{t(`state_${progress.state}`)}</Badge>
        {!step.locked && <Badge>{t(`tool_${step.toolLevel}`)}</Badge>}
        <Badge>{data.aiMode === "no_ai" ? t("no_ai_badge") : t(`ai_${data.aiMode}`)}</Badge>
        {!step.locked && step.estimatedMinutes && <Badge>{t("minutes", { n: step.estimatedMinutes })}</Badge>}
      </div>

      {step.locked ? (
        <p className="alert info">{t("state_locked")}</p>
      ) : (
        <>
          <TaskCard step={step} />
          {step.why && (
            <div className="alert ok">
              <h2 style={{ marginTop: 0 }}>{t("why_title")}</h2>
              <p className="prewrap">{pick(step.why, locale)}</p>
            </div>
          )}
          {progress.state !== "passed" && <AttemptPanel base={base} view={data} onDone={reload} />}
          <HintPanel base={base} view={data} onDone={reload} />
          <ProvePanel base={base} view={data} step={step} onDone={reload} />
          {data.aiMode === "full_ai" && progress.attemptCount > 0 && <MentorChat base={base} />}
        </>
      )}

      <div className="row" style={{ marginTop: "1.5rem" }}>
        {data.prevStepId && (
          <Link className="button secondary" href={`/learn/${enrollmentId}/${data.prevStepId}`}>
            {t("prev_step")}
          </Link>
        )}
        <span className="spacer" />
        {data.nextStepId && progress.state === "passed" && (
          <Link className="button" href={`/learn/${enrollmentId}/${data.nextStepId}`}>
            {t("next_step")}
          </Link>
        )}
      </div>
    </section>
  );
}

function TaskCard({ step }: { step: Unlocked }) {
  const { t, locale } = useApp();
  const notes = step.toolNotes ?? {};
  return (
    <div className="card" style={{ marginTop: "1rem" }}>
      <h2 style={{ marginTop: 0 }}>{t("your_task")}</h2>
      <p className="prewrap">{pick(step.task, locale)}</p>
      {step.plantedProblems.length > 0 && (
        <div className="alert info">
          <strong>{t("planted_intro")}</strong>
          <ul>
            {step.plantedProblems.map((p, i) => (
              <li key={i}>
                <strong>{pick(p.title, locale)}</strong>: {pick(p.symptom, locale)}
                <div className="muted">{pick(p.realWorldContext, locale)}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(notes.safetyRules?.length || notes.noCardOption || notes.freeAlternative || notes.walkthroughUrl) && (
        <details open={!!notes.safetyRules?.length}>
          <summary>{t("safety")}</summary>
          {notes.safetyRules && (
            <ul>
              {notes.safetyRules.map((r, i) => (
                <li key={i}>{pick(r, locale)}</li>
              ))}
            </ul>
          )}
          {notes.noCardOption && (
            <p>
              <strong>{t("no_card")}:</strong> {pick(notes.noCardOption, locale)}
            </p>
          )}
          {notes.freeAlternative && (
            <p>
              <strong>{t("free_alt")}:</strong> {pick(notes.freeAlternative, locale)}
            </p>
          )}
          {notes.walkthroughUrl && (
            <p>
              <a href={notes.walkthroughUrl} target="_blank" rel="noopener noreferrer">
                {t("walkthrough")}
              </a>
            </p>
          )}
        </details>
      )}
    </div>
  );
}

function AttemptPanel({ base, view, onDone }: { base: string; view: LearnerStepView; onDone: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const [description, setDescription] = useState("");
  const [output, setOutput] = useState("");
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{t("try_first")}</h2>
      {view.progress.attemptCount === 0 && <p className="muted">{t("try_first_intro")}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api(`${base}/attempts`, {
              method: "POST",
              body: { description, ...(output.trim() ? { output } : {}) },
            });
            setDescription("");
            setOutput("");
            onDone();
          });
        }}
      >
        <ErrorBox error={action.error} />
        <Field label={t("what_did_you_try")} hint={t("attempt_min_hint")}>
          <textarea required minLength={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={t("output_optional")}>
          <textarea className="code" dir="ltr" maxLength={4000} value={output} onChange={(e) => setOutput(e.target.value)} />
        </Field>
        <button disabled={action.busy}>{t("log_attempt")}</button>
      </form>
      {view.attempts.length > 0 && (
        <details>
          <summary>
            {t("your_attempts")} ({view.progress.attemptCount})
          </summary>
          <ul className="list">
            {view.attempts.map((a) => (
              <li key={a.id}>
                <div className="muted">{new Date(a.createdAt).toLocaleString()}</div>
                <div className="prewrap">{a.description}</div>
                {a.artifacts?.output && (
                  <pre className="prewrap" dir="ltr">
                    <code>{a.artifacts.output}</code>
                  </pre>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function HintPanel({ base, view, onDone }: { base: string; view: LearnerStepView; onDone: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const [question, setQuestion] = useState("");
  const { progress, aiMode } = view;
  const left = progress.hintLimit - progress.hintsUsed;
  if (aiMode === "no_ai" || progress.hintLimit === 0) {
    return (
      <div className="card">
        <h2 style={{ marginTop: 0 }}>{t("get_hint")}</h2>
        <p className="muted">{t("hints_disabled")}</p>
      </div>
    );
  }
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{t("get_hint")}</h2>
      <p className="muted">{t("hints_left", { used: progress.hintsUsed, limit: progress.hintLimit })}</p>
      {view.hints.map((h) => (
        <div key={h.id} className="alert info">
          <div className="muted">
            {t("hint_level", { n: h.level })} · {h.source === "ai" ? t("hint_ai") : t("hint_authored")}
          </div>
          {h.learnerQuestion && <div className="muted">“{h.learnerQuestion}”</div>}
          <div className="prewrap">{h.shown}</div>
        </div>
      ))}
      {progress.state === "passed" ? null : progress.attemptCount === 0 ? (
        <p className="muted">{t("hints_locked")}</p>
      ) : left <= 0 ? (
        <p className="muted">{t("no_hints_left")}</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api(`${base}/hints`, { method: "POST", body: question.trim() ? { question } : {} });
              setQuestion("");
              onDone();
            });
          }}
        >
          <ErrorBox error={action.error} />
          <Field label={t("hint_question")}>
            <input maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} />
          </Field>
          <button className="secondary" disabled={action.busy}>
            {action.busy ? t("loading") : t("use_hint")}
          </button>
        </form>
      )}
    </div>
  );
}

function ProvePanel({
  base,
  view,
  step,
  onDone,
}: {
  base: string;
  view: LearnerStepView;
  step: Unlocked;
  onDone: () => void;
}) {
  const { t } = useApp();
  const action = useAction();
  const [run, setRun] = useState<CheckRun | null>(view.lastCheck);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  // Poll a running background check every 2 s; refresh the step when it finishes.
  useEffect(() => {
    if (!run || (run.status !== "queued" && run.status !== "running")) return;
    const timer = setTimeout(() => {
      api<CheckRun>(`/check-runs/${run.id}`)
        .then((r) => {
          setRun(r);
          if (r.status !== "queued" && r.status !== "running") onDoneRef.current();
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearTimeout(timer);
  }, [run]);

  const startCheck = (body: Record<string, unknown>) =>
    void action.run(async () => {
      const r = await api<CheckRun>(`${base}/check`, { method: "POST", body });
      setRun(r);
      if (r.status !== "queued") onDone();
    });

  const { state, attemptCount } = view.progress;
  const canCheck = state !== "passed" && state !== "checking" && attemptCount > 0;
  const busy = action.busy || run?.status === "queued" || run?.status === "running";

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{t("prove_it")}</h2>
      <ErrorBox error={action.error} />
      {attemptCount === 0 && state !== "passed" && <p className="muted">{t("hints_locked")}</p>}
      {step.checkType === "quiz" && (
        <QuizForm check={step.check as QuizCheck} disabled={!canCheck || busy} onSubmit={(answers) => startCheck({ answers })} />
      )}
      {step.checkType === "url" && (
        <SingleInputCheck
          label={t("your_url")}
          placeholder={`https://…${(step.check as UrlCheck).pathHint ?? ""}`}
          disabled={!canCheck || busy}
          onSubmit={(url) => startCheck({ url })}
        />
      )}
      {step.checkType === "github" && (
        <>
          <ul>
            {(step.check as GithubCheck).rules.map((r, i) => (
              <li key={i}>
                <code>{r.kind}</code> {r.path && <code>{r.path}</code>}
              </li>
            ))}
          </ul>
          <SingleInputCheck
            label={t("your_repo")}
            placeholder="https://github.com/you/repo"
            disabled={!canCheck || busy}
            onSubmit={(repoUrl) => startCheck({ repoUrl })}
          />
        </>
      )}
      {(step.checkType === "evidence" || step.checkType === "no_ai_test") && (
        <EvidenceForm base={base} view={view} step={step} disabled={!canCheck} onDone={onDone} />
      )}
      {run && <RunResult run={run} />}
    </div>
  );
}

function QuizForm({
  check,
  disabled,
  onSubmit,
}: {
  check: QuizCheck;
  disabled: boolean;
  onSubmit: (answers: number[][]) => void;
}) {
  const { t, locale } = useApp();
  const [answers, setAnswers] = useState<number[][]>(() => check.questions.map(() => []));
  const toggle = (q: number, o: number, multiple: boolean) =>
    setAnswers((a) =>
      a.map((sel, i) => (i !== q ? sel : multiple ? (sel.includes(o) ? sel.filter((x) => x !== o) : [...sel, o]) : [o])),
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(answers);
      }}
    >
      {check.questions.map((q, qi) => (
        <fieldset key={qi}>
          <legend>
            {qi + 1}. {pick(q.prompt, locale)}
          </legend>
          {q.options.map((o, oi) => (
            <label key={oi} className="option">
              <input
                type={q.multiple ? "checkbox" : "radio"}
                name={`q${qi}`}
                checked={answers[qi].includes(oi)}
                onChange={() => toggle(qi, oi, q.multiple)}
              />
              {pick(o, locale)}
            </label>
          ))}
          {q.explanation && <p className="muted">{pick(q.explanation, locale)}</p>}
        </fieldset>
      ))}
      <button disabled={disabled}>{t("check_now")}</button>
    </form>
  );
}

function SingleInputCheck({
  label,
  placeholder,
  disabled,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  disabled: boolean;
  onSubmit: (v: string) => void;
}) {
  const { t } = useApp();
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value.trim());
      }}
    >
      <Field label={label}>
        <input type="url" dir="ltr" required placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <button disabled={disabled}>{t("check_now")}</button>
    </form>
  );
}

function EvidenceForm({
  base,
  view,
  step,
  disabled,
  onDone,
}: {
  base: string;
  view: LearnerStepView;
  step: Unlocked;
  disabled: boolean;
  onDone: () => void;
}) {
  const { t, locale } = useApp();
  const action = useAction();
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const check = step.check as EvidenceCheck | { timeLimitMinutes: number };

  return (
    <>
      {"prompt" in check ? (
        <>
          <p className="prewrap">{pick(check.prompt, locale)}</p>
          <ul>
            {check.rubric.map((r, i) => (
              <li key={i}>{pick(r, locale)}</li>
            ))}
          </ul>
        </>
      ) : (
        <Timer base={base} minutes={check.timeLimitMinutes} startedAt={view.progress.timedStartedAt ?? null} onStart={onDone} />
      )}
      {view.submission?.status === "pending" ? (
        <p className="alert info">{t("submission_pending")}</p>
      ) : !("prompt" in check) && !view.progress.timedStartedAt ? null : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api(`${base}/submissions`, { method: "POST", body: { body, ...(url.trim() ? { url: url.trim() } : {}) } });
              onDone();
            });
          }}
        >
          <ErrorBox error={action.error} />
          <Field label={t("evidence_body")}>
            <textarea required minLength={10} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <Field label={t("evidence_url")}>
            <input type="url" dir="ltr" pattern="https://.*" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <button disabled={disabled || action.busy}>{t("submit_evidence")}</button>
        </form>
      )}
    </>
  );
}

function RunResult({ run }: { run: CheckRun }) {
  const { t } = useApp();
  const r = (run.result ?? {}) as {
    reason?: string;
    status?: number;
    expectStatus?: number;
    bodyMatched?: boolean;
    checkedUrl?: string;
    score?: number;
    passMark?: number;
    correct?: boolean[];
    rules?: { kind: string; path?: string; ok: boolean }[];
  };
  if (run.status === "queued" || run.status === "running") return <p className="alert info">{t("checking")}</p>;
  const kind = run.status === "passed" ? "ok" : run.status === "error" ? "info" : "error";
  const msg = run.status === "passed" ? t("check_passed") : run.status === "error" ? t("check_error") : t("check_failed");
  return (
    <div className={`alert ${kind}`}>
      <strong>{msg}</strong>
      <ul>
        {r.score !== undefined && r.passMark !== undefined && (
          <li>{t("score", { score: Math.round(r.score * 100), need: Math.round(r.passMark * 100) })}</li>
        )}
        {r.correct && <li>{r.correct.map((c, i) => `${i + 1}${c ? "✓" : "✗"}`).join("  ")}</li>}
        {r.checkedUrl && (
          <li dir="ltr">
            <code>{r.checkedUrl}</code>
            {r.status !== undefined && ` → ${r.status}${r.expectStatus ? ` (${r.expectStatus})` : ""}`}
            {r.bodyMatched === false && " · body ✗"}
          </li>
        )}
        {r.rules?.map((rule, i) => (
          <li key={i}>
            <code>{rule.kind}</code> {rule.path && <code>{rule.path}</code>}: {rule.ok ? t("rule_ok") : t("rule_fail")}
          </li>
        ))}
        {r.reason && (
          <li>
            <code>{r.reason}</code>
          </li>
        )}
      </ul>
    </div>
  );
}

function MentorChat({ base }: { base: string }) {
  const { t } = useApp();
  const { data, setData } = useLoad((signal) => api<ChatMessage[]>(`${base}/mentor/messages`, { signal }), [base]);
  const action = useAction();
  const [message, setMessage] = useState("");
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{t("mentor_chat")}</h2>
      <div className="chat" aria-live="polite">
        {data?.map((m) => (
          <div key={m.id} className={`bubble ${m.role}`}>
            {m.content}
          </div>
        ))}
      </div>
      <ErrorBox error={action.error} />
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            const res = await api<{ learner: ChatMessage; mentor: ChatMessage }>(`${base}/mentor/messages`, {
              method: "POST",
              body: { message },
            });
            setData((d) => [...(d ?? []), res.learner, res.mentor]);
            setMessage("");
          });
        }}
      >
        <input
          style={{ flex: 1 }}
          required
          maxLength={1000}
          placeholder={t("mentor_placeholder")}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <button disabled={action.busy}>{action.busy ? "…" : t("send")}</button>
      </form>
    </div>
  );
}

/** No-AI test: the learner starts the clock; the API records when, and the submission's elapsed time. */
function Timer({
  base,
  minutes,
  startedAt,
  onStart,
}: {
  base: string;
  minutes: number;
  startedAt: string | null;
  onStart: () => void;
}) {
  const { t } = useApp();
  const action = useAction();
  const deadline = startedAt ? new Date(new Date(startedAt).getTime() + minutes * 60_000).toISOString() : null;
  const left = useTimeLeft(deadline);
  if (!startedAt)
    return (
      <div className="alert info">
        <p>{t("timer_intro", { n: minutes })}</p>
        <ErrorBox error={action.error} />
        <button
          type="button"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await api(`${base}/timer`, { method: "POST" });
              onStart();
            })
          }
        >
          {t("timer_start")}
        </button>
      </div>
    );
  return (
    <p className={`timer ${left === 0 ? "late" : ""}`} aria-live="polite">
      {left === 0 ? t("time_up") : t("time_left", { time: formatLeft(left ?? 0) })}
    </p>
  );
}
