import {
  AiMode,
  CheckType,
  InstitutionRole,
  Locale,
  ToolLevel,
  TrackStatus,
} from '../generated/prisma/client';
import { containsMarker } from '../ai-mentor/guardrails';
import { validateCheckConfig } from '../checks/check-configs';
import type { LText } from '../common/i18n/ltext';

/*
 * Pure content rules (no I/O), so they are easy to unit test:
 *   - who may edit / approve
 *   - the approval state machine
 *   - "ready for review" checks
 */

export const EDIT_ROLES: InstitutionRole[] = ['author', 'teacher', 'inst_admin'];
export const APPROVE_ROLES: InstitutionRole[] = ['teacher', 'inst_admin'];

export interface Actor {
  roles: InstitutionRole[]; // roles in the track's institution
  isPlatformAdmin: boolean;
}

/**
 * Platform-catalog tracks (no institution) are managed by platform admins only.
 * Institution tracks: authors/teachers/admins edit; only teachers/admins approve.
 */
export function canEdit(actor: Actor, institutionScoped: boolean): boolean {
  if (actor.isPlatformAdmin) return true;
  return institutionScoped && actor.roles.some((r) => EDIT_ROLES.includes(r));
}

export function canApprove(actor: Actor, institutionScoped: boolean): boolean {
  if (actor.isPlatformAdmin) return true;
  return institutionScoped && actor.roles.some((r) => APPROVE_ROLES.includes(r));
}

// ───────────── State machine ─────────────

export type WorkflowAction = 'submit' | 'approve' | 'request_changes' | 'archive';

const TRANSITIONS: Record<
  WorkflowAction,
  { from: TrackStatus; to: TrackStatus; needs: 'edit' | 'approve' }
> = {
  submit: { from: 'draft', to: 'in_review', needs: 'edit' },
  request_changes: { from: 'in_review', to: 'draft', needs: 'approve' },
  approve: { from: 'in_review', to: 'published', needs: 'approve' },
  archive: { from: 'published', to: 'archived', needs: 'approve' },
};

export type TransitionResult =
  | { ok: true; from: TrackStatus; to: TrackStatus }
  | { ok: false; reason: 'FORBIDDEN' | 'INVALID_TRANSITION' };

export function planTransition(
  status: TrackStatus,
  action: WorkflowAction,
  actor: Actor,
  institutionScoped: boolean,
): TransitionResult {
  const rule = TRANSITIONS[action];
  const allowed =
    rule.needs === 'edit'
      ? canEdit(actor, institutionScoped)
      : canApprove(actor, institutionScoped);
  if (!allowed) return { ok: false, reason: 'FORBIDDEN' };
  if (status !== rule.from) return { ok: false, reason: 'INVALID_TRANSITION' };
  return { ok: true, from: rule.from, to: rule.to };
}

/** Content can be changed only while it is a draft. */
export const isEditable = (status: TrackStatus) => status === 'draft';

// ───────────── Readiness ─────────────

export interface StepForReview {
  id: string;
  title: LText;
  task: LText;
  why: LText;
  plantedProblems: { title: LText; symptom: LText; realWorldContext: LText }[];
  hints: { level: number; text: LText }[];
  maxHints: number;
  toolLevel: ToolLevel;
  toolNotes: {
    noCardOption?: LText;
    safetyRules?: LText[];
    walkthroughUrl?: string;
    freeAlternative?: LText;
    paidEquivalent?: LText;
  };
  aiMode: AiMode | null;
  checkType: CheckType;
  checkConfig: unknown;
  aiGenerated: boolean;
  humanReviewedAt: Date | null;
  /** Teacher-only answer strings; must never appear in text learners see. */
  solutionMarkers?: string[];
}

export interface TrackForReview {
  title: LText;
  summary: LText;
  languages: Locale[];
  defaultAiMode: AiMode;
  projects: { id: string; title: LText; goal: LText; steps: StepForReview[] }[];
}

export type ReadinessCode =
  | 'TRACK_EMPTY'
  | 'PROJECT_EMPTY'
  | 'NO_HINTS'
  | 'HINTS_OUT_OF_ORDER'
  | 'HINT_LIMIT_TOO_LOW'
  | 'CHECK_CONFIG_INVALID'
  | 'L3_NEEDS_NO_CARD_OPTION'
  | 'L3_NEEDS_SAFETY_RULES'
  | 'L4_NEEDS_ALTERNATIVE'
  | 'AI_STEP_NOT_REVIEWED'
  | 'MISSING_TRANSLATION'
  | 'SOLUTION_VISIBLE';

export interface ReadinessIssue {
  code: ReadinessCode;
  /** e.g. "projects.0.steps.2.hints" */
  path: string;
  stepId?: string;
  locale?: Locale;
}

/** Lists everything that blocks a track from going to review. Empty list = ready. */
export function readinessIssues(track: TrackForReview): ReadinessIssue[] {
  const issues: ReadinessIssue[] = [];
  const nonEnglish = track.languages.filter((l) => l !== 'en');

  const needText = (t: LText | undefined, path: string, stepId?: string) => {
    if (!t) return;
    for (const locale of nonEnglish) {
      if (!t[locale]?.trim()) issues.push({ code: 'MISSING_TRANSLATION', path, stepId, locale });
    }
  };

  needText(track.title, 'title');
  needText(track.summary, 'summary');
  if (!track.projects.length) issues.push({ code: 'TRACK_EMPTY', path: 'projects' });

  track.projects.forEach((p, pi) => {
    const pp = `projects.${pi}`;
    needText(p.title, `${pp}.title`);
    needText(p.goal, `${pp}.goal`);
    if (!p.steps.length) issues.push({ code: 'PROJECT_EMPTY', path: `${pp}.steps` });

    p.steps.forEach((s, si) => {
      const sp = `${pp}.steps.${si}`;
      const at = (code: ReadinessCode, field: string) =>
        issues.push({ code, path: `${sp}.${field}`, stepId: s.id });
      const mode = s.aiMode ?? track.defaultAiMode;

      if (mode !== 'no_ai') {
        if (!s.hints.length) at('NO_HINTS', 'hints');
        if (s.maxHints < 1) at('HINT_LIMIT_TOO_LOW', 'maxHints');
      }
      if (s.hints.some((h, i) => i > 0 && h.level < s.hints[i - 1].level))
        at('HINTS_OUT_OF_ORDER', 'hints');

      if (!validateCheckConfig(s.checkType, s.checkConfig).ok)
        at('CHECK_CONFIG_INVALID', 'checkConfig');

      if (s.toolLevel === 'L3') {
        if (!s.toolNotes.noCardOption?.en) at('L3_NEEDS_NO_CARD_OPTION', 'toolNotes.noCardOption');
        if (!s.toolNotes.safetyRules?.length) at('L3_NEEDS_SAFETY_RULES', 'toolNotes.safetyRules');
      }
      if (
        s.toolLevel === 'L4' &&
        !s.toolNotes.walkthroughUrl &&
        s.checkType !== 'quiz' &&
        s.checkType !== 'evidence'
      ) {
        at('L4_NEEDS_ALTERNATIVE', 'toolNotes.walkthroughUrl');
      }

      if (s.aiGenerated && !s.humanReviewedAt) at('AI_STEP_NOT_REVIEWED', 'humanReviewedAt');

      // A hint or task that contains the answer defeats "try first" (same matcher as the mentor guard).
      if (s.solutionMarkers?.length) {
        const visible: [string, LText | undefined][] = [
          ['title', s.title],
          ['task', s.task],
          ...s.hints.map((h, hi): [string, LText] => [`hints.${hi}.text`, h.text]),
          ...s.plantedProblems.flatMap((pr, ri): [string, LText][] => [
            [`plantedProblems.${ri}.title`, pr.title],
            [`plantedProblems.${ri}.symptom`, pr.symptom],
          ]),
        ];
        for (const [field, text] of visible) {
          const all = [text?.en, text?.ur].filter(Boolean).join('\n');
          if (all && containsMarker(all, s.solutionMarkers)) at('SOLUTION_VISIBLE', field);
        }
      }

      needText(s.title, `${sp}.title`, s.id);
      needText(s.task, `${sp}.task`, s.id);
      needText(s.why, `${sp}.why`, s.id);
      s.hints.forEach((h, hi) => needText(h.text, `${sp}.hints.${hi}.text`, s.id));
      s.plantedProblems.forEach((pr, ri) => {
        needText(pr.title, `${sp}.plantedProblems.${ri}.title`, s.id);
        needText(pr.symptom, `${sp}.plantedProblems.${ri}.symptom`, s.id);
      });
    });
  });
  return issues;
}
