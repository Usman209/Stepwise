import { Prisma } from '../generated/prisma/client';
import type { LText } from '../common/i18n/ltext';
import type { StepForReview, TrackForReview } from './content-policy';

export const treeInclude = {
  projects: {
    orderBy: { position: 'asc' },
    include: { steps: { orderBy: { position: 'asc' } } },
  },
} satisfies Prisma.TrackInclude;

export type TrackTree = Prisma.TrackGetPayload<{ include: typeof treeInclude }>;
type StepRow = TrackTree['projects'][number]['steps'][number];

/** JSONB columns come back as JsonValue; they were validated on write, so narrowing here is safe. */
function stepForReview(s: StepRow): StepForReview {
  return {
    id: s.id,
    title: s.title as unknown as LText,
    task: s.task as unknown as LText,
    why: s.why as unknown as LText,
    plantedProblems: s.plantedProblems as unknown as StepForReview['plantedProblems'],
    hints: s.hints as unknown as StepForReview['hints'],
    maxHints: s.maxHints,
    toolLevel: s.toolLevel,
    toolNotes: s.toolNotes as unknown as StepForReview['toolNotes'],
    aiMode: s.aiMode,
    checkType: s.checkType,
    checkConfig: s.checkConfig,
    aiGenerated: s.aiGenerated,
    humanReviewedAt: s.humanReviewedAt,
    solutionMarkers: s.solutionMarkers,
  };
}

export function toReviewShape(t: TrackTree): TrackForReview {
  return {
    title: t.title as unknown as LText,
    summary: t.summary as unknown as LText,
    languages: t.languages,
    defaultAiMode: t.defaultAiMode,
    projects: t.projects.map((p) => ({
      id: p.id,
      title: p.title as unknown as LText,
      goal: p.goal as unknown as LText,
      steps: p.steps.map(stepForReview),
    })),
  };
}

const trackHeader = (t: TrackTree) => ({
  id: t.id,
  institutionId: t.institutionId,
  lineageId: t.lineageId,
  revision: t.revision,
  title: t.title,
  summary: t.summary,
  subject: t.subject,
  level: t.level,
  languages: t.languages,
  defaultAiMode: t.defaultAiMode,
});

/** Full content for authors and teachers, including teacher-only fields. */
export function staffView(t: TrackTree) {
  return {
    ...trackHeader(t),
    view: 'staff' as const,
    status: t.status,
    origin: t.origin,
    revisionOfId: t.revisionOfId,
    submittedAt: t.submittedAt,
    publishedAt: t.publishedAt,
    archivedAt: t.archivedAt,
    updatedAt: t.updatedAt,
    projects: t.projects.map((p) => ({
      id: p.id,
      position: p.position,
      title: p.title,
      goal: p.goal,
      steps: p.steps.map((s) => ({
        id: s.id,
        position: s.position,
        title: s.title,
        task: s.task,
        plantedProblems: s.plantedProblems,
        hints: s.hints,
        maxHints: s.maxHints,
        why: s.why,
        toolLevel: s.toolLevel,
        toolNotes: s.toolNotes,
        aiMode: s.aiMode,
        checkType: s.checkType,
        checkConfig: s.checkConfig,
        solutionMarkers: s.solutionMarkers,
        estimatedMinutes: s.estimatedMinutes,
        aiGenerated: s.aiGenerated,
        humanReviewedAt: s.humanReviewedAt,
      })),
    })),
  };
}

/**
 * Catalog outline for learners: enough to decide whether to enroll. No hints, no "why",
 * no check answers, no solution markers. Step content is served by the learner engine (Phase 4).
 */
export function outlineView(t: TrackTree) {
  return {
    ...trackHeader(t),
    view: 'outline' as const,
    publishedAt: t.publishedAt,
    projects: t.projects.map((p) => ({
      id: p.id,
      title: p.title,
      goal: p.goal,
      steps: p.steps.map((s) => ({
        id: s.id,
        title: s.title,
        toolLevel: s.toolLevel,
        checkType: s.checkType,
        estimatedMinutes: s.estimatedMinutes,
        plantedProblemCount: Array.isArray(s.plantedProblems) ? s.plantedProblems.length : 0,
      })),
    })),
  };
}

export const trackListSelect = {
  id: true,
  institutionId: true,
  lineageId: true,
  revision: true,
  title: true,
  summary: true,
  subject: true,
  level: true,
  languages: true,
  status: true,
  origin: true,
  publishedAt: true,
  updatedAt: true,
} satisfies Prisma.TrackSelect;
