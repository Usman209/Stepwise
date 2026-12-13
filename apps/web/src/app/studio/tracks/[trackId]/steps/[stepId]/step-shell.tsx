"use client";

import { useApp } from "@/components/app-provider";
import { Crumbs, studioHome } from "@/components/studio";
import { Badge, ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick, type MessageKey } from "@/lib/i18n";
import type { StepDefinition, StudioStepOverview } from "@/lib/types";

/**
 * Step editor shell (7a.1): where the step sits, what it currently is, and its versions.
 * The typed editor form replaces the summary in 7a.2.
 */
export function StepShell({ trackId, stepId }: { trackId: string; stepId: string }) {
  const { t, locale } = useApp();
  const { data, error } = useLoad(
    (signal) => api<StudioStepOverview>(`/studio/steps/${encodeURIComponent(stepId)}`, { signal }),
    [stepId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  // A step id from another track in the URL: send the user to the right place rather than mislabel it.
  if (data.track.id !== trackId) return <p className="alert error">{t("err_not_found")}</p>;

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
        {data.step.aiGenerated && (
          <Badge kind={data.step.humanReviewed ? "ok" : "ai"}>
            {data.step.humanReviewed ? t("reviewed") : t("ai_generated")}
          </Badge>
        )}
      </div>
      {!data.can.publish && <p className="alert info">{t("publish_needs_approver")}</p>}
      <p className="alert info">{t("editor_next")}</p>

      <h2>{t("step_summary")}</h2>
      {data.latest ? <Summary def={data.latest.definition} /> : <p className="muted">{t("no_versions")}</p>}

      <h2>{t("versions")}</h2>
      {data.versions.length === 0 ? (
        <p className="muted">{t("none")}</p>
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
              <span className="muted">{new Date(v.publishedAt ?? v.createdAt).toLocaleDateString(locale === "ur" ? "ur-PK" : "en-GB")}</span>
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
  );
}
