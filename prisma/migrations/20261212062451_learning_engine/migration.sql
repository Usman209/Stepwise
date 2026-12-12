-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('active', 'completed', 'withdrawn');

-- CreateEnum
CREATE TYPE "StepState" AS ENUM ('locked', 'available', 'attempted', 'checking', 'passed');

-- CreateEnum
CREATE TYPE "CheckRunStatus" AS ENUM ('queued', 'running', 'passed', 'failed', 'error');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('pending', 'approved', 'changes_requested');

-- CreateEnum
CREATE TYPE "MentorKind" AS ENUM ('hint', 'chat');

-- CreateEnum
CREATE TYPE "AiMessageRole" AS ENUM ('learner', 'mentor', 'system_refusal');

-- CreateEnum
CREATE TYPE "HintSource" AS ENUM ('authored', 'ai');

-- CreateTable
CREATE TABLE "enrollments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "lineageId" UUID NOT NULL,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "step_progress" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "stepId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "state" "StepState" NOT NULL DEFAULT 'locked',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "hintsUsed" INTEGER NOT NULL DEFAULT 0,
    "failedChecks" INTEGER NOT NULL DEFAULT 0,
    "lastActivityAt" TIMESTAMP(3),
    "passedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "step_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempts" (
    "id" UUID NOT NULL,
    "progressId" UUID NOT NULL,
    "description" VARCHAR(4000) NOT NULL,
    "artifacts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hint_requests" (
    "id" UUID NOT NULL,
    "progressId" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "learnerQuestion" VARCHAR(1000),
    "shown" TEXT NOT NULL,
    "source" "HintSource" NOT NULL,
    "aiMessageId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hint_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" UUID NOT NULL,
    "progressId" UUID NOT NULL,
    "kind" "MentorKind" NOT NULL,
    "role" "AiMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "promptKey" VARCHAR(80),
    "promptVersion" INTEGER,
    "model" VARCHAR(80),
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "guardTriggered" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage_daily" (
    "userId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ai_usage_daily_pkey" PRIMARY KEY ("userId","day")
);

-- CreateTable
CREATE TABLE "check_runs" (
    "id" UUID NOT NULL,
    "progressId" UUID NOT NULL,
    "checkType" "CheckType" NOT NULL,
    "status" "CheckRunStatus" NOT NULL DEFAULT 'queued',
    "input" JSONB NOT NULL,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" UUID NOT NULL,
    "progressId" UUID NOT NULL,
    "body" VARCHAR(8000) NOT NULL,
    "url" VARCHAR(2000),
    "status" "SubmissionStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "enrollments_trackId_idx" ON "enrollments"("trackId");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_userId_lineageId_key" ON "enrollments"("userId", "lineageId");

-- CreateIndex
CREATE INDEX "step_progress_state_lastActivityAt_idx" ON "step_progress"("state", "lastActivityAt");

-- CreateIndex
CREATE UNIQUE INDEX "step_progress_enrollmentId_stepId_key" ON "step_progress"("enrollmentId", "stepId");

-- CreateIndex
CREATE UNIQUE INDEX "step_progress_enrollmentId_sequence_key" ON "step_progress"("enrollmentId", "sequence");

-- CreateIndex
CREATE INDEX "attempts_progressId_createdAt_idx" ON "attempts"("progressId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "hint_requests_aiMessageId_key" ON "hint_requests"("aiMessageId");

-- CreateIndex
CREATE INDEX "hint_requests_progressId_createdAt_idx" ON "hint_requests"("progressId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_messages_progressId_kind_createdAt_idx" ON "ai_messages"("progressId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "check_runs_progressId_createdAt_idx" ON "check_runs"("progressId", "createdAt");

-- CreateIndex
CREATE INDEX "submissions_progressId_createdAt_idx" ON "submissions"("progressId", "createdAt");

-- CreateIndex
CREATE INDEX "submissions_status_createdAt_idx" ON "submissions"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_progress" ADD CONSTRAINT "step_progress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_progress" ADD CONSTRAINT "step_progress_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "steps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_progressId_fkey" FOREIGN KEY ("progressId") REFERENCES "step_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hint_requests" ADD CONSTRAINT "hint_requests_progressId_fkey" FOREIGN KEY ("progressId") REFERENCES "step_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hint_requests" ADD CONSTRAINT "hint_requests_aiMessageId_fkey" FOREIGN KEY ("aiMessageId") REFERENCES "ai_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_progressId_fkey" FOREIGN KEY ("progressId") REFERENCES "step_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_daily" ADD CONSTRAINT "ai_usage_daily_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_runs" ADD CONSTRAINT "check_runs_progressId_fkey" FOREIGN KEY ("progressId") REFERENCES "step_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_progressId_fkey" FOREIGN KEY ("progressId") REFERENCES "step_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE;
