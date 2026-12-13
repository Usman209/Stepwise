"use client";

import { StepDefinition as StepSchema } from "@stepwise/schema";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { StepEditor } from "@/components/step-editor/step-editor";
import type { Draft } from "@/components/step-editor/model";
import { saveQuestionToPool, type BankContext } from "@/components/step-editor/quiz";
import { Crumbs, poolsHome, studioHome } from "@/components/studio";
import { Badge, ErrorBox, Loading, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick, type MessageKey } from "@/lib/i18n";
import type { StepDefinition, StudioStepOverview } from "@/lib/types";

/** Step editor page: the typed form for draft tracks, a read-only summary for locked ones. */
export function StepShell({ trackId, stepId }: { trackId: string; stepId: string }) {
  const { t, locale } = useApp();
  const url = `/studio/steps/${encodeURIComponent(stepId)}`;
  const { data, error, setData } = useLoad((signal) => api<StudioStepOverview>(url, { signal }), [url]);
  const save = useAction();
  const start = useAction();
  // The newest version this editor is based on (set on load and after each save): a save
  // from an older base is refused with 409, so two editors never overwrite each other silently.
  const [savedBase, setSavedBase] = useState<string | null | undefined>(undefined);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  // A step id from another track in the URL: say so rather than mislabel it.
  if (data.track.id !== trackId) return <p className="alert error">{t("err_not_found")}</p>;

  const base = savedBase === undefined ? (data.latest?.versionId ?? null) : savedBase;
  const onSave = async (definition: Draft) => {
    const next = await save.run(() =>
      api<StudioStepOverview>(`${url}/draft`, { method: "PUT", body: { baseVersionId: base, definition } }),
    );
    if (!next) return false;
    setSavedBase(next.latest?.versionId ?? null);
    setData(next);
    return true;
  };
  const bank: BankContext = {
    pools: data.pools,
    scopeId: data.track.institutionId,
    manageHref: poolsHome(data.track.institutionId),
    saveToBank: async (poolId, question) => {
      if (!(await saveQuestionToPool(poolId, question))) return false;
      setData({
        ...data,
        pools: data.pools.map((p) => (p.id === poolId ? { ...p, questionCount: p.questionCount + 1 } : p)),
      });
      return true;
    },
  };

  const published = data.latest?.published ? StepSchema.safeParse(data.latest.definition) : null;

  return (
    <section>
      <Crumbs
        items={[
          { label: t("studio"), href: studioHome(data.track.institutionId) },
          { label: pick(data.track.title, locale), href: `/studio/tracks/${data.track.id}` },
          { label: `${data.project.position + 1}. ${pick(data.project.title, locale)}`, href: `/studio/tracks/${data.track.id}` },
          { label: `${data.step.position + 1}. ${pick(data.step.title, locale)}` },
        ]}
      />
      <h1>{pick(data.step.title, locale)}</h1>
      <div className="row">
        <Badge kind={data.track.status}>{t(`status_${data.track.status}`)}</Badge>
        <Badge>{t("revision", { n: data.track.revision })}</Badge>
        {data.latest && (
          <Badge kind={data.latest.published ? "published" : undefined}>
            {t("version_n", {
              n: data.versions.find((v) => v.id === data.latest!.versionId)?.version ?? 1,
            })}{" "}
            · {data.latest.published ? t("status_published") : t("status_draft")}
          </Badge>
        )}
        {data.step.aiGenerated && (
          <Badge kind={data.step.humanReviewed ? "ok" : "ai"}>
            {data.step.humanReviewed ? t("reviewed") : t("ai_generated")}
          </Badge>
        )}
      </div>
      {!data.can.publish && <p className="alert info">{t("publish_needs_approver")}</p>}

      {!data.editable && <p className="alert info">{t("step_locked")}</p>}

      {data.editable && !data.latest && (
        <div className="card">
          <p>{t("start_from_current_intro")}</p>
          <ErrorBox error={start.error} />
          <button
            disabled={start.busy}
            onClick={() =>
              void start.run(async () => {
                const next = await api<StudioStepOverview>(`${url}/draft/from-legacy`, { method: "POST" });
                setSavedBase(next.latest?.versionId ?? null);
                setData(next);
              })
            }
          >
            {t("start_from_current")}
          </button>
        </div>
      )}

      {data.editable && data.latest && (
        <StepEditor
          initial={data.latest.definition as Draft}
          serverIssues={data.latest.issues}
          rubrics={data.rubrics}
          bank={bank}
          saving={save.busy}
          error={save.error}
          onSave={onSave}
        />
      )}

      {!data.editable && published?.success && <Summary def={published.data} />}

      <h2>{t("versions")}</h2>
      {data.versions.length === 0 ? (
        <p className="muted">{t("no_versions")}</p>
      ) : (
        <ul className="list card">
          {data.versions.map((v) => (
            <li key={v.id} className="row">
              <span>{t("version_n", { n: v.version })}</span>
              {v.id === data.currentPublishedVersionId ? (
                <Badge kind="ok">{t("version_live")}</Badge>
              ) : v.publishedAt ? (
                <Badge kind="published">{t("status_published")}</Badge>
              ) : (
                <Badge>{t("version_unpublished")}</Badge>
              )}
              <span className="muted">
                {new Date(v.publishedAt ?? v.createdAt).toLocaleDateString(locale === "ur" ? "ur-PK" : "en-GB")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Summary({ def }: { def: StepDefinition }) {
  const { t } = useApp();
  const rule = def.passRule.kind === "combined" ? def.passRule.all.map((r) => r.kind) : [def.passRule.kind];
  return (
    <>
      <h2>{t("step_summary")}</h2>
      <dl className="card summary">
        <dt>{t("step_type")}</dt>
        <dd>{t(`step_type_${def.type}` as MessageKey)}</dd>
        <dt>{t("ai_mode")}</dt>
        <dd>{t(`ai_mode_${def.aiMode}` as MessageKey)}</dd>
        <dt>{t("hand_ins")}</dt>
        <dd>{def.handIn.map((h) => t(`handin_${h.type}` as MessageKey)).join(" · ")}</dd>
        <dt>{t("pass_rule")}</dt>
        <dd>{rule.map((k) => t(`pass_${k}` as MessageKey)).join(" + ")}</dd>
      </dl>
    </>
  );
}
