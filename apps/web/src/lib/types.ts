import type { BankQuestion, StepDefinition } from "@stepwise/schema";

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
  cohort: { id: string; name: string } | null;
  group: LearnerGroup | null;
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
    timedStartedAt?: string | null;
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

// ───────────── Teaching and proof (Phase 5) ─────────────

export interface CohortListItem {
  id: string;
  name: string;
  startDate: string | null;
  archivedAt: string | null;
  track: { id: string; title: LText; revision: number };
  learners: number;
  groups: number;
}

export interface CohortDetail {
  id: string;
  institutionId: string;
  name: string;
  startDate: string | null;
  groupSizeMin: number;
  groupSizeMax: number;
  joinCodeExpiresAt: string | null;
  joinCodeActive: boolean;
  aiModeOverrides: Record<string, AiMode>;
  learners: number;
  track: {
    id: string;
    lineageId: string;
    revision: number;
    title: LText;
    defaultAiMode: AiMode;
    projects: { id: string; title: LText; steps: { id: string; title: LText; aiMode: AiMode | null; checkType: CheckType }[] }[];
  };
}

export type GroupRole = "builder" | "reviewer" | "fixer";

export interface CohortGroup {
  id: string;
  name: string;
  externalChatUrl: string | null;
  members: { enrollmentId: string; user: { id: string; displayName: string } }[];
  roles: { projectId: string; enrollmentId: string; role: GroupRole }[];
}

export interface ProgressMatrix {
  steps: { sequence: number; id: string; title: LText; checkType: CheckType }[];
  learners: {
    enrollmentId: string;
    displayName: string;
    status: EnrollmentSummary["status"];
    completedAt: string | null;
    group: { id: string; name: string } | null;
    passed: number;
    states: StepState[];
  }[];
}

export type StuckReason = "many_attempts" | "hints_exhausted" | "failed_checks" | "inactive";

export interface StuckItem {
  enrollmentId: string;
  displayName: string;
  step: { id: string; title: LText; sequence: number };
  reasons: StuckReason[];
  attempts: number;
  hintsUsed: number;
  failedChecks: number;
  lastActivityAt: string | null;
}

export interface ReviewItem {
  id: string;
  body: string;
  url: string | null;
  status: "pending" | "approved" | "changes_requested";
  elapsedSec: number | null;
  createdAt: string;
  learner: { displayName: string; enrollmentId: string };
  cohort: { id: string; name: string } | null;
  track: { title: LText };
  step: { id: string; title: LText; checkType: CheckType; prompt?: LText; rubric?: LText[]; timeLimitMinutes?: number };
  process: { attempts: number; hintsUsed: number };
  reviews: {
    id: string;
    reviewerType: "teacher" | "peer";
    decision: "approved" | "changes_requested";
    feedback: string;
    createdAt: string;
    reviewer: { displayName: string };
  }[];
}

export interface LearningGain {
  learners: number;
  withPre: number;
  withBoth: number;
  avgPre: number | null;
  avgPost: number | null;
  avgNormalizedGain: number | null;
  lateSubmissions: number;
}

export interface ReteachSuggestion {
  id: string;
  stepId: string;
  stepTitle: LText | null;
  learnerCount: number;
  suggestion: string;
  status: "proposed" | "approved" | "dismissed";
  createdAt: string;
}

export type AssessmentKind = "pre" | "post";

export interface LearnerAssessment {
  kind: AssessmentKind;
  title: LText;
  timeLimitMin: number;
  status: "open" | "locked" | "in_progress" | "submitted";
  opensAt: string | null;
  attempt: { startedAt: string; deadlineAt: string; submittedAt: string | null; score: number | null } | null;
}

export interface AssessmentSession {
  kind: AssessmentKind;
  title: LText;
  timeLimitMin: number;
  startedAt: string;
  deadlineAt: string;
  questions: { prompt: LText; options: LText[] }[];
}

export interface StaffAssessment {
  id: string;
  kind: AssessmentKind;
  title: LText;
  questions: { prompt: LText; options: LText[]; correct: number[] }[];
  timeLimitMin: number;
  delayDays: number;
}

export interface Certificate {
  id: string;
  publicId: string;
  displayName: string;
  issuedAt: string;
  valid: boolean;
  revokedAt: string | null;
  revokedReason: string | null;
  snapshot: {
    track: { title: LText; revision: number; subject: string; level: TrackLevel };
    issuer: string;
    cohort: string | null;
    enrolledAt: string;
    completedAt: string;
    evidence: { stepsPassed: number; stepsTotal: number; byCheckType: Record<string, number>; reviewedSubmissions: number };
  };
  learningGain: { status: "pending" | "measured"; pre: number | null; post: number | null; normalizedGain: number | null };
}

export interface LearnerGroup {
  id: string;
  name: string;
  externalChatUrl: string | null;
  members: { displayName: string; me: boolean }[];
  myRoles: { projectId: string; role: GroupRole }[];
}

/** Process evidence for one learner, as staff see it. */
export interface LearnerEvidence {
  id: string;
  status: EnrollmentSummary["status"];
  createdAt: string;
  completedAt: string | null;
  user: { displayName: string };
  steps: {
    sequence: number;
    state: StepState;
    attemptCount: number;
    hintsUsed: number;
    failedChecks: number;
    passedAt: string | null;
    timedStartedAt: string | null;
    step: { id: string; title: LText; checkType: CheckType };
    attempts: { description: string; artifacts: { output?: string }; createdAt: string }[];
    hints: { level: number; learnerQuestion: string | null; source: string; createdAt: string }[];
    aiMessages: { role: string; content: string; guardTriggered: boolean; createdAt: string }[];
    checkRuns: { status: string; result: Record<string, unknown> | null; createdAt: string }[];
    submissions: {
      id: string;
      body: string;
      url: string | null;
      status: string;
      elapsedSec: number | null;
      createdAt: string;
      reviews: { reviewerType: string; decision: string; feedback: string; createdAt: string }[];
    }[];
  }[];
  assessments: { score: number | null; late: boolean; submittedAt: string | null; assessment: { kind: AssessmentKind } }[];
}

// ───────────── Studio (Phase 7a) ─────────────

export type { StepDefinition };

export interface StudioStepVersion {
  id: string;
  version: number;
  publishedAt: string | null;
  createdAt: string;
}

/** GET /studio/steps/:stepId */
export interface StudioStepOverview {
  track: { id: string; title: LText; status: TrackStatus; revision: number; institutionId: string | null };
  project: { id: string; title: LText; position: number };
  step: { id: string; position: number; title: LText; aiGenerated: boolean; humanReviewed: boolean };
  versions: StudioStepVersion[];
  currentPublishedVersionId: string | null;
  /** Newest version. A draft may be incomplete: `issues` lists what blocks publishing. */
  latest: {
    versionId: string;
    published: boolean;
    definition: unknown;
    issues: { path: string; message: string }[];
  } | null;
  /** Rubrics of the track, with criteria for a preview. */
  rubrics: { id: string; title: LText; version: number; criteria: { id: string; label: LText; maxPoints: number }[] }[];
  /** Question pools a quiz can draw from: the institution's, then the platform's. */
  pools: PoolSummary[];
  /** The track is a draft, so its steps can be edited. */
  editable: boolean;
  can: { edit: true; publish: boolean };
}

/** A question bank pool (7a.3). */
export interface PoolSummary {
  id: string;
  institutionId: string | null;
  title: LText;
  questionCount: number;
  updatedAt: string;
}

/** A pool with its questions and answer keys (editors only). */
export interface PoolDetail extends PoolSummary {
  questions: { id: string; question: BankQuestion; updatedAt: string }[];
}
