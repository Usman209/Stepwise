"use client";

import { useRouter } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { StepEditor } from "@/components/step-editor/step-editor";
import { starterDraft, type Draft } from "@/components/step-editor/model";
import { Crumbs, studioHome } from "@/components/studio";
import { ErrorBox, Loading, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { OutlineTrack, StaffTrack, StudioStepOverview } from "@/lib/types";

/** A new step: the same typed form, starting from a sensible draft. Saving creates the step. */
export function NewStep({ trackId, projectId }: { trackId: string; projectId: string }) {
  const { t, locale } = useApp();
  const router = useRouter();
  const save = useAction();
  const { data: track, error } = useLoad(
    (signal) => api<StaffTrack | OutlineTrack>(`/tracks/${encodeURIComponent(trackId)}`, { signal }),
    [trackId],
  );
  if (error) return <ErrorBox error={error} />;
  if (!track) return <Loading />;
  if (track.view !== "staff") return <p className="alert error">{t("err_forbidden")}</p>;
  const project = track.projects.find((p) => p.id === projectId);
  if (!project) return <p className="alert error">{t("err_not_found")}</p>;
  if (track.status !== "draft") return <p className="alert info">{t("step_locked")}</p>;

  const onSave = async (definition: Draft) => {
    const created = await save.run(() =>
      api<StudioStepOverview>(`/studio/projects/${encodeURIComponent(projectId)}/steps`, {
        method: "POST",
        body: { definition },
      }),
    );
    if (!created) return false;
    router.replace(`/studio/tracks/${trackId}/steps/${created.step.id}`);
    return true;
  };

  return (
    <section>
      <Crumbs
        items={[
          { label: t("studio"), href: studioHome(track.institutionId) },
          { label: pick(track.title, locale), href: `/studio/tracks/${track.id}` },
          { label: `${project.position + 1}. ${pick(project.title, locale)}`, href: `/studio/tracks/${track.id}` },
          { label: t("new_step") },
        ]}
      />
      <h1>{t("new_step")}</h1>
      <StepEditor initial={starterDraft(track.level)} rubrics={[]} saving={save.busy} error={save.error} onSave={onSave} />
    </section>
  );
}
