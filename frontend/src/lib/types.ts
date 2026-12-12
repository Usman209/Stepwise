/** Shapes returned by the Stepwise API (/api/v1). Kept by hand; the API is the source of truth. */

export type Locale = "en" | "ur";
export interface LText {
  en: string;
  ur?: string;
}

export type InstitutionRole = "learner" | "teacher" | "author" | "inst_admin";
export const INSTITUTION_ROLES: InstitutionRole[] = [
  "learner",
  "teacher",
  "author",
  "inst_admin",
];

export type TrackStatus = "draft" | "in_review" | "published" | "archived";
export type TrackLevel = "beginner" | "intermediate" | "advanced";
export type AiMode = "no_ai" | "hints_only" | "full_ai";
export type ToolLevel = "L1" | "L2" | "L3" | "L4";
export type CheckType = "quiz" | "url" | "github" | "evidence" | "no_ai_test";

export const TRACK_LEVELS: TrackLevel[] = ["beginner", "intermediate", "advanced"];
export const AI_MODES: AiMode[] = ["no_ai", "hints_only", "full_ai"];
export const TOOL_LEVELS: ToolLevel[] = ["L1", "L2", "L3", "L4"];
export const CHECK_TYPES: CheckType[] = ["quiz", "url", "github", "evidence", "no_ai_test"];

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Me {
  id: string;
  email: string;
  displayName: string;
  locale: Locale;
  isPlatformAdmin: boolean;
  certNameConsent: boolean;
  dir: "ltr" | "rtl";
  institutions: { institution: { id: string; name: string; slug: string }; roles: InstitutionRole[] }[];
}

export interface TrackListItem {
  id: string;
  institutionId: string | null;
  lineageId: string;
  revision: number;
  title: LText;
  summary: LText;
  subject: string;
  level: TrackLevel;
  languages: Locale[];
  status: TrackStatus;
  origin: string;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PlantedProblem {
  title: LText;
  symptom: LText;
  realWorldContext: LText;
}
export interface Hint {
  level: 1 | 2 | 3;
  text: LText;
}
export interface ToolNotes {
  freeAlternative?: LText;
  paidEquivalent?: LText;
  safetyRules?: LText[];
  noCardOption?: LText;
  walkthroughUrl?: string;
}

export interface StaffStep {
  id: string;
  position: number;
  title: LText;
  task: LText;
  plantedProblems: PlantedProblem[];
  hints: Hint[];
  maxHints: number;
  why: LText;
  toolLevel: ToolLevel;
  toolNotes: ToolNotes | null;
  aiMode: AiMode | null;
  checkType: CheckType;
  checkConfig: Record<string, unknown>;
  solutionMarkers: string[];
  estimatedMinutes: number | null;
  aiGenerated: boolean;
  humanReviewedAt: string | null;
}

interface TrackHeader {
  id: string;
  institutionId: string | null;
  lineageId: string;
  revision: number;
  title: LText;
  summary: LText;
  subject: string;
  level: TrackLevel;
  languages: Locale[];
  defaultAiMode: AiMode;
}

export interface StaffTrack extends TrackHeader {
  view: "staff";
  status: TrackStatus;
  origin: string;
  revisionOfId: string | null;
  submittedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  projects: { id: string; position: number; title: LText; goal: LText; steps: StaffStep[] }[];
}

export interface OutlineTrack extends TrackHeader {
  view: "outline";
  publishedAt: string | null;
  projects: {
    id: string;
    title: LText;
    goal: LText;
    steps: {
      id: string;
      title: LText;
      toolLevel: ToolLevel;
      checkType: CheckType;
      estimatedMinutes: number | null;
      plantedProblemCount: number;
    }[];
  }[];
}

export interface ReadinessIssue {
  code: string;
  path: string;
  stepId?: string;
  locale?: Locale;
}

export interface ContentReview {
  id: string;
  action: string;
  comment: string | null;
  createdAt: string;
  actor?: { id: string; displayName: string } | null;
  fromStatus: TrackStatus;
  toStatus: TrackStatus;
}

export interface AiDraftJob {
  id: string;
  trackId: string;
  status: "queued" | "running" | "succeeded" | "failed";
  result: unknown;
  error: { code?: string; message?: string } | null;
  model: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface Member {
  membershipId: string;
  role: InstitutionRole;
  joinedAt: string;
  user: { id: string; displayName: string; email?: string };
}

export interface Invitation {
  id: string;
  role: InstitutionRole;
  email: string | null;
  maxUses: number;
  uses: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

// ───────────── Learning (Phase 4) ─────────────

export type StepState = "locked" | "available" | "attempted" | "checking" | "passed";

export interface EnrollmentSummary {
  id: string;
  status: "active" | "completed" | "withdrawn";
  createdAt: string;
  completedAt: string | null;
  track: { id: string; title: LText; summary: LText; subject: string; level: TrackLevel; revision: number };
  progress: { total: number; passed: number; currentStepId: string | null };
}

export interface EnrollmentDetail extends EnrollmentSummary {
  projects: {
    id: string;
    title: LText;
    goal: LText;
    steps: {
      id: string;
      title: LText;
      toolLevel: ToolLevel;
      checkType: CheckType;
      estimatedMinutes: number | null;
      state: StepState;
      attemptCount: number;
      hintsUsed: number;
    }[];
  }[];
}

export interface QuizCheck {
  passMark: number;
  questions: { prompt: LText; options: LText[]; multiple: boolean; explanation?: LText }[];
}
export interface UrlCheck {
  expectStatus: number;
  expectBodyContains?: string;
  pathHint?: string;
}
export interface GithubCheck {
  rules: { kind: string; path?: string }[];
}
export interface EvidenceCheck {
  prompt: LText;
  rubric: LText[];
  reviewer: "teacher" | "peer";
  acceptsFile: boolean;
}

export interface CheckRun {
  id: string;
  checkType?: CheckType;
  status: "queued" | "running" | "passed" | "failed" | "error";
  result: Record<string, unknown> | null;
  createdAt: string;
  finishedAt: string | null;
}

export type LearnerStepBody =
  | { id: string; title: LText; checkType: CheckType; locked: true }
  | {
      id: string;
      title: LText;
      task: LText;
      plantedProblems: { title: LText; symptom: LText; realWorldContext: LText }[];
      toolLevel: ToolLevel;
      toolNotes: ToolNotes | null;
      checkType: CheckType;
      check: QuizCheck | UrlCheck | GithubCheck | EvidenceCheck | { timeLimitMinutes: number };
      estimatedMinutes: number | null;
      locked: false;
      why?: LText;
    };

export interface LearnerStepView {
  enrollmentId: string;
  position: { sequence: number; total: number };
  prevStepId: string | null;
  nextStepId: string | null;
  step: LearnerStepBody;
  aiMode: AiMode;
  progress: {
    state: StepState;
    attemptCount: number;
    hintsUsed: number;
    hintLimit: number;
    failedChecks: number;
    passedAt: string | null;
  };
  hints: { id: string; level: number; shown: string; source: "authored" | "ai"; learnerQuestion: string | null; createdAt: string }[];
  attempts: { id: string; description: string; artifacts: { output?: string }; createdAt: string }[];
  lastCheck: CheckRun | null;
  submission: { id: string; body: string; url: string | null; status: string; createdAt: string } | null;
}

export interface ChatMessage {
  id: string;
  role: "learner" | "mentor" | "system_refusal";
  content: string;
  createdAt: string;
}
