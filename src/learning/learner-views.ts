import { CheckType, StepState } from '../generated/prisma/client';
import type { LText } from '../common/i18n/ltext';
import type {
  EvidenceConfigDto,
  GithubConfigDto,
  NoAiTestConfigDto,
  QuizConfigDto,
  UrlConfigDto,
} from '../checks/check-configs';
import { revealsWhy } from './learning-policy';

/**
 * What a learner may see of a step's check. Quiz answers, and anything only a teacher should
 * know, never leave the server; quiz explanations appear once the step is passed.
 */
export function publicCheck(type: CheckType, raw: unknown, state: StepState) {
  switch (type) {
    case 'quiz': {
      const c = raw as QuizConfigDto;
      return {
        passMark: c.passMark,
        questions: c.questions.map((q) => ({
          prompt: q.prompt,
          options: q.options,
          multiple: q.correct.length > 1,
          ...(revealsWhy(state) && q.explanation ? { explanation: q.explanation } : {}),
        })),
      };
    }
    case 'url': {
      const c = raw as UrlConfigDto;
      return {
        expectStatus: c.expectStatus,
        expectBodyContains: c.expectBodyContains,
        pathHint: c.pathHint,
      };
    }
    case 'github': {
      const c = raw as GithubConfigDto;
      return { rules: c.rules.map((r) => ({ kind: r.kind, path: r.path ?? r.workflowFile })) };
    }
    case 'evidence': {
      const c = raw as EvidenceConfigDto;
      return {
        prompt: c.prompt,
        rubric: c.rubric,
        reviewer: c.reviewer,
        acceptsFile: c.acceptsFile,
      };
    }
    case 'no_ai_test': {
      const c = raw as NoAiTestConfigDto;
      return { timeLimitMinutes: c.timeLimitMinutes };
    }
  }
}

export interface StepRowForView {
  id: string;
  title: unknown;
  task: unknown;
  why: unknown;
  plantedProblems: unknown;
  toolLevel: string;
  toolNotes: unknown;
  checkType: CheckType;
  checkConfig: unknown;
  estimatedMinutes: number | null;
}

/** The step as the learner sees it in its current state. Locked steps show only their title. */
export function learnerStep(s: StepRowForView, state: StepState) {
  if (state === 'locked') {
    return { id: s.id, title: s.title as LText, checkType: s.checkType, locked: true as const };
  }
  return {
    id: s.id,
    title: s.title as LText,
    task: s.task as LText,
    plantedProblems: s.plantedProblems as unknown[],
    toolLevel: s.toolLevel,
    toolNotes: s.toolNotes,
    checkType: s.checkType,
    check: publicCheck(s.checkType, s.checkConfig, state),
    estimatedMinutes: s.estimatedMinutes,
    locked: false as const,
    // The concept explanation is the reward for passing, not a shortcut to it.
    ...(revealsWhy(state) ? { why: s.why as LText } : {}),
  };
}
