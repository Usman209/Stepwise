"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/app-provider";
import { StepForm } from "@/components/step-form";
import { Crumbs, studioHome } from "@/components/studio";
import { TrackMetaFields } from "@/components/track-meta";
import { Badge, ErrorBox, Field, LTextInput, Loading, cleanLText, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type {
  AiDraftJob,
  ContentReview,
  LText,
  OutlineTrack,
  ReadinessIssue,
  StaffStep,
  StaffTrack,
} from "@/lib/types";

type Project = StaffTrack["projects"][number];

export function TrackEditor({ trackId }: { trackId: string }) {
  const { t, locale } = useApp();
  const base = `/tracks/${encodeURIComponent(trackId)}`;
  const { data: track, error, reload } = useLoad(
    (signal) => api<StaffTrack | OutlineTrack>(base, { signal }),
    [base],
  );
  // Bumped after every change so readiness and history refresh with the content.
  const [version, setVersion] = useState(0);
  const changed = () => {
    reload();
    setVersion((v) => v + 1);
  };

  if (error) return <ErrorBox error={error} />;
  if (!track) return <Loading />;
  if (track.view !== "staff") return <p className="alert error">{t("err_forbidden")}</p>;
  const editable = track.status === "draft";

  return (
    <section>
      <Crumbs items={[{ label: t("studio"), href: studioHome(track.institutionId) }, { label: pick(track.title, locale) }]} />
      <h1>{pick(track.title, locale)}</h1>
      <div className="row">
        <Badge kind={track.status}>{t(`status_${track.status}`)}</Badge>
        <Badge>{t("revision", { n: track.revision })}</Badge>
        {track.origin !== "human" && <Badge kind="ai">{track.origin}</Badge>}
        <Badge>{track.languages.join(" · ")}</Badge>
        <Link href={`/tracks/${track.id}`}>{t("nav_catalog")} ↗</Link>
      </div>
      {!editable && <p className="alert info">{t("locked")}</p>}

      {editable && <MetaEditor track={track} onSaved={changed} />}
      {editable && <Readiness trackId={trackId} version={version} />}
      <Workflow track={track} onChanged={changed} />
      {editable && <AiDraftPanel trackId={trackId} onDone={changed} />}

      <h2>{t("projects")}</h2>
      {track.projects.map((p, i) => (
        <ProjectCard
          key={p.id}
          project={p}
          index={i}
          track={track}
          editable={editable}
          onChanged={changed}
        />
      ))}
      {editable && <AddProject trackId={trackId} onAdded={changed} />}

      <History trackId={trackId} version={version} />
    </section>
  );
}

function MetaEditor({ track, onSaved }: { track: StaffTrack; onSaved: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const [title, setTitle] = useState<LText>(track.title);
  const [summary, setSummary] = useState<LText>(track.summary);
  const [subject, setSubject] = useState(track.subject);
  const [level, setLevel] = useState(track.level);
  const [languages, setLanguages] = useState(track.languages);
  const [aiMode, setAiMode] = useState(track.defaultAiMode);

  return (
    <details className="card">
      <summary>{t("edit")}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api(`/tracks/${track.id}`, {
              method: "PATCH",
              body: {
                title: cleanLText(title),
                summary: cleanLText(summary),
                subject,
                level,
                languages,
                defaultAiMode: aiMode,
              },
            });
            onSaved();
          });
        }}
      >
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
          aiMode={aiMode}
          setAiMode={setAiMode}
        />
        <button disabled={action.busy}>{t("save")}</button>
      </form>
    </details>
  );
}

function Readiness({ trackId, version }: { trackId: string; version: number }) {
  const { t } = useApp();
  const { data, error } = useLoad(
    (signal) => api<{ ready: boolean; issues: ReadinessIssue[] }>(`/tracks/${trackId}/readiness`, { signal }),
    [trackId, version],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  if (data.ready) return <p className="alert ok">{t("ready")}</p>;
  return (
    <details className="alert error">
      <summary>{t("not_ready", { n: data.issues.length })}</summary>
      <ul>
        {data.issues.map((i, k) => (
          <li key={k}>
            <code>{i.code}</code> <span className="muted">{i.path}</span>
            {i.locale && <span className="muted"> ({i.locale})</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Workflow({ track, onChanged }: { track: StaffTrack; onChanged: () => void }) {
  const { t } = useApp();
  const router = useRouter();
  const action = useAction();
  const [comment, setComment] = useState("");
  const post = (path: string, needsComment = false) =>
    void action.run(async () => {
      if (needsComment && !comment.trim()) throw new Error(t("required") + ": " + t("comment"));
      await api(`/tracks/${track.id}/${path}`, {
        method: "POST",
        body: comment.trim() ? { comment: comment.trim() } : {},
      });
      setComment("");
      onChanged();
    });

  return (
    <div className="card">
      <ErrorBox error={action.error} />
      {track.status !== "archived" && (
        <Field label={t("comment")}>
          <textarea maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      )}
      <div className="row">
        {track.status === "draft" && (
          <button disabled={action.busy} onClick={() => post("submit")}>
            {t("submit")}
          </button>
        )}
        {track.status === "in_review" && (
          <>
            <button disabled={action.busy} onClick={() => post("approve")}>
              {t("approve")}
            </button>
            <button className="secondary" disabled={action.busy} onClick={() => post("request-changes", true)}>
              {t("request_changes")}
            </button>
          </>
        )}
        {track.status === "published" && (
          <button className="danger" disabled={action.busy} onClick={() => post("archive")}>
            {t("archive")}
          </button>
        )}
        {(track.status === "published" || track.status === "archived") && (
          <button
            className="secondary"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                const next = await api<StaffTrack>(`/tracks/${track.id}/revise`, { method: "POST" });
                router.push(`/studio/tracks/${next.id}`);
              })
            }
          >
            {t("revise")}
          </button>
        )}
      </div>
    </div>
  );
}

function AiDraftPanel({ trackId, onDone }: { trackId: string; onDone: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const [brief, setBrief] = useState("");
  const [projectCount, setProjects] = useState(2);
  const [stepsPerProject, setSteps] = useState(3);
  const [includeUrdu, setUrdu] = useState(false);
  const [job, setJob] = useState<AiDraftJob | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  // Poll the job every 3 s until it finishes; the draft runs in the background on the API.
  useEffect(() => {
    if (!job || job.status === "succeeded" || job.status === "failed") return;
    const timer = setTimeout(() => {
      api<AiDraftJob>(`/ai-draft-jobs/${job.id}`)
        .then((j) => {
          setJob(j);
          if (j.status === "succeeded") onDoneRef.current();
        })
        .catch(() => setJob({ ...job, status: "failed", error: { message: "Polling failed" } }));
    }, 3000);
    return () => clearTimeout(timer);
  }, [job]);

  const running = job && (job.status === "queued" || job.status === "running");
  return (
    <details className="card">
      <summary>{t("ai_draft")}</summary>
      <p className="muted">{t("ai_note")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            const j = await api<AiDraftJob>(`/tracks/${trackId}/ai-draft`, {
              method: "POST",
              body: { brief, projectCount, stepsPerProject, includeUrdu },
            });
            setJob({ ...j, error: null, result: null, model: null, finishedAt: null, trackId });
          });
        }}
      >
        <ErrorBox error={action.error} />
        <Field label={t("ai_brief")}>
          <textarea required minLength={20} maxLength={4000} value={brief} onChange={(e) => setBrief(e.target.value)} />
        </Field>
        <div className="grid2">
          <Field label={t("ai_projects")}>
            <input type="number" min={1} max={4} value={projectCount} onChange={(e) => setProjects(Number(e.target.value))} />
          </Field>
          <Field label={t("ai_steps")}>
            <input type="number" min={1} max={6} value={stepsPerProject} onChange={(e) => setSteps(Number(e.target.value))} />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={includeUrdu} onChange={(e) => setUrdu(e.target.checked)} />
          {t("ai_urdu")}
        </label>
        <button disabled={action.busy || !!running}>{t("ai_start")}</button>
      </form>
      {job && (
        <p className={`alert ${job.status === "failed" ? "error" : job.status === "succeeded" ? "ok" : "info"}`}>
          {t("ai_job", { status: job.status })}
          {job.error?.message && <> — {job.error.message}</>}
          {job.error?.code && !job.error.message && <> — {job.error.code}</>}
        </p>
      )}
    </details>
  );
}

function AddProject({ trackId, onAdded }: { trackId: string; onAdded: () => void }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="secondary" onClick={() => setOpen(true)}>
        {t("add_project")}
      </button>
    );
  return (
    <ProjectForm
      onCancel={() => setOpen(false)}
      onSubmit={async (body) => {
        await api(`/tracks/${trackId}/projects`, { method: "POST", body });
        setOpen(false);
        onAdded();
      }}
    />
  );
}

function ProjectForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: { title: LText; goal: LText };
  onSubmit: (body: { title: LText; goal: LText }) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const action = useAction();
  const [title, setTitle] = useState<LText>(initial?.title ?? { en: "" });
  const [goal, setGoal] = useState<LText>(initial?.goal ?? { en: "" });
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(() => onSubmit({ title: cleanLText(title), goal: cleanLText(goal) }));
      }}
    >
      <ErrorBox error={action.error} />
      <LTextInput label={t("title")} labelUr={t("title_ur")} value={title} onChange={setTitle} maxLength={200} />
      <LTextInput label={t("goal")} labelUr={t("goal_ur")} value={goal} onChange={setGoal} maxLength={2000} multiline />
      <div className="row">
        <button disabled={action.busy}>{t("save")}</button>
        <button type="button" className="secondary" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/** Swaps item i with i+dir and returns the new id order. */
function moved<T extends { id: string }>(items: T[], i: number, dir: -1 | 1): string[] {
  const ids = items.map((x) => x.id);
  [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  return ids;
}

function ProjectCard({
  project,
  index,
  track,
  editable,
  onChanged,
}: {
  project: Project;
  index: number;
  track: StaffTrack;
  editable: boolean;
  onChanged: () => void;
}) {
  const { t, locale } = useApp();
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [stepForm, setStepForm] = useState<StaffStep | "new" | null>(null);
  const last = index === track.projects.length - 1;

  const reorderProjects = (dir: -1 | 1) =>
    void action.run(async () => {
      await api(`/tracks/${track.id}/projects/order`, { method: "PUT", body: { ids: moved(track.projects, index, dir) } });
      onChanged();
    });

  if (editing)
    return (
      <ProjectForm
        initial={project}
        onCancel={() => setEditing(false)}
        onSubmit={async (body) => {
          await api(`/projects/${project.id}`, { method: "PATCH", body });
          setEditing(false);
          onChanged();
        }}
      />
    );

  return (
    <div className="card">
      <div className="row">
        <h3 style={{ margin: 0 }}>
          {index + 1}. {pick(project.title, locale)}
        </h3>
        <span className="spacer" />
        {editable && (
          <>
            <button className="secondary small" disabled={index === 0 || action.busy} onClick={() => reorderProjects(-1)} aria-label={t("move_up")}>
              ↑
            </button>
            <button className="secondary small" disabled={last || action.busy} onClick={() => reorderProjects(1)} aria-label={t("move_down")}>
              ↓
            </button>
            <button className="secondary small" onClick={() => setEditing(true)}>
              {t("edit")}
            </button>
            <button
              className="danger small"
              disabled={action.busy}
              onClick={() => {
                if (!confirm(t("confirm_delete"))) return;
                void action.run(async () => {
                  await api(`/projects/${project.id}`, { method: "DELETE" });
                  onChanged();
                });
              }}
            >
              {t("delete")}
            </button>
          </>
        )}
      </div>
      <p className="muted">{pick(project.goal, locale)}</p>
      <ErrorBox error={action.error} />
      <ol className="list">
        {project.steps.map((s, i) =>
          stepForm !== null && stepForm !== "new" && stepForm.id === s.id ? (
            <li key={s.id}>
              <StepForm
                projectId={project.id}
                step={s}
                requireUr={false}
                onCancel={() => setStepForm(null)}
                onDone={() => {
                  setStepForm(null);
                  onChanged();
                }}
              />
            </li>
          ) : (
            <StepRow
              key={s.id}
              step={s}
              index={i}
              project={project}
              trackId={track.id}
              editable={editable}
              onEdit={() => setStepForm(s)}
              onChanged={onChanged}
            />
          ),
        )}
      </ol>
      {editable &&
        (stepForm === "new" ? (
          <StepForm
            projectId={project.id}
            requireUr={false}
            onCancel={() => setStepForm(null)}
            onDone={() => {
              setStepForm(null);
              onChanged();
            }}
          />
        ) : (
          <button className="secondary small" onClick={() => setStepForm("new")}>
            {t("add_step")}
          </button>
        ))}
    </div>
  );
}

function StepRow({
  step,
  index,
  project,
  trackId,
  editable,
  onEdit,
  onChanged,
}: {
  step: StaffStep;
  index: number;
  project: Project;
  trackId: string;
  editable: boolean;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const { t, locale } = useApp();
  const action = useAction();
  const needsReview = step.aiGenerated && !step.humanReviewedAt;
  const call = (path: string, method: string, body?: Record<string, unknown>) =>
    void action.run(async () => {
      await api(path, { method, body });
      onChanged();
    });

  return (
    <li>
      <div className="row">
        <span>
          {index + 1}. {pick(step.title, locale)}
        </span>
        <span className="badge">{t(`tool_${step.toolLevel}`)}</span>
        <span className="badge">{t(`check_${step.checkType}`)}</span>
        {step.aiGenerated && (
          <Badge kind={needsReview ? "ai" : "ok"}>{needsReview ? t("ai_generated") : t("reviewed")}</Badge>
        )}
        <span className="spacer" />
        <Link className="small" href={`/studio/tracks/${trackId}/steps/${step.id}`}>
          {t("open_editor")}
        </Link>
        {editable && (
          <>
            {needsReview && (
              <button className="small" disabled={action.busy} onClick={() => call(`/steps/${step.id}/confirm-review`, "POST")}>
                {t("confirm_review")}
              </button>
            )}
            <button
              className="secondary small"
              disabled={index === 0 || action.busy}
              aria-label={t("move_up")}
              onClick={() => call(`/projects/${project.id}/steps/order`, "PUT", { ids: moved(project.steps, index, -1) })}
            >
              ↑
            </button>
            <button
              className="secondary small"
              disabled={index === project.steps.length - 1 || action.busy}
              aria-label={t("move_down")}
              onClick={() => call(`/projects/${project.id}/steps/order`, "PUT", { ids: moved(project.steps, index, 1) })}
            >
              ↓
            </button>
            <button className="secondary small" onClick={onEdit}>
              {t("edit")}
            </button>
            <button
              className="danger small"
              disabled={action.busy}
              onClick={() => confirm(t("confirm_delete")) && call(`/steps/${step.id}`, "DELETE")}
            >
              {t("delete")}
            </button>
          </>
        )}
      </div>
      <ErrorBox error={action.error} />
    </li>
  );
}

function History({ trackId, version }: { trackId: string; version: number }) {
  const { t } = useApp();
  const { data } = useLoad(
    (signal) => api<ContentReview[]>(`/tracks/${trackId}/reviews`, { signal }),
    [trackId, version],
  );
  if (!data?.length) return null;
  return (
    <>
      <h2>{t("history")}</h2>
      <ul className="list card">
        {data.map((r) => (
          <li key={r.id}>
            <strong>{r.action}</strong>{" "}
            <span className="muted">
              {t(`status_${r.fromStatus}`)} → {t(`status_${r.toStatus}`)} · {r.actor?.displayName ?? "—"} ·{" "}
              {new Date(r.createdAt).toLocaleString()}
            </span>
            {r.comment && <p style={{ margin: "0.25rem 0 0" }}>{r.comment}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}
