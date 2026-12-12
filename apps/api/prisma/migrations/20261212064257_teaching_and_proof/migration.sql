-- CreateEnum
CREATE TYPE "GroupRole" AS ENUM ('builder', 'reviewer', 'fixer');

-- CreateEnum
CREATE TYPE "AssessmentKind" AS ENUM ('pre', 'post');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('approved', 'changes_requested');

-- CreateEnum
CREATE TYPE "ReviewerType" AS ENUM ('teacher', 'peer');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('proposed', 'approved', 'dismissed');

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "cohortId" UUID;

-- AlterTable
ALTER TABLE "step_progress" ADD COLUMN     "timedStartedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "elapsedSec" INTEGER;

-- CreateTable
CREATE TABLE "cohorts" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "startDate" DATE,
    "groupSizeMin" INTEGER NOT NULL DEFAULT 3,
    "groupSizeMax" INTEGER NOT NULL DEFAULT 5,
    "joinCodeHash" TEXT,
    "joinCodeExpiresAt" TIMESTAMP(3),
    "aiModeOverrides" JSONB NOT NULL DEFAULT '{}',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "cohorts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "groups" (
    "id" UUID NOT NULL,
    "cohortId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "externalChatUrl" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_members" (
    "id" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,

    CONSTRAINT "group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_role_assignments" (
    "id" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "role" "GroupRole" NOT NULL,

    CONSTRAINT "group_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL,
    "lineageId" UUID NOT NULL,
    "kind" "AssessmentKind" NOT NULL,
    "title" JSONB NOT NULL,
    "questions" JSONB NOT NULL,
    "timeLimitMin" INTEGER NOT NULL DEFAULT 20,
    "delayDays" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_attempts" (
    "id" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "answers" JSONB,
    "score" DOUBLE PRECISION,
    "late" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "assessment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "submissionId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "reviewerType" "ReviewerType" NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "feedback" VARCHAR(4000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "publicId" VARCHAR(16) NOT NULL,
    "displayName" VARCHAR(80) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" VARCHAR(500),

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reteach_suggestions" (
    "id" UUID NOT NULL,
    "cohortId" UUID NOT NULL,
    "stepId" UUID NOT NULL,
    "learnerCount" INTEGER NOT NULL,
    "suggestion" TEXT NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'proposed',
    "promptKey" VARCHAR(80),
    "promptVersion" INTEGER,
    "model" VARCHAR(80),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reteach_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cohorts_joinCodeHash_key" ON "cohorts"("joinCodeHash");

-- CreateIndex
CREATE INDEX "cohorts_institutionId_idx" ON "cohorts"("institutionId");

-- CreateIndex
CREATE INDEX "groups_cohortId_idx" ON "groups"("cohortId");

-- CreateIndex
CREATE UNIQUE INDEX "group_members_enrollmentId_key" ON "group_members"("enrollmentId");

-- CreateIndex
CREATE INDEX "group_members_groupId_idx" ON "group_members"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "group_role_assignments_groupId_projectId_enrollmentId_key" ON "group_role_assignments"("groupId", "projectId", "enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_lineageId_kind_key" ON "assessments"("lineageId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_attempts_assessmentId_enrollmentId_key" ON "assessment_attempts"("assessmentId", "enrollmentId");

-- CreateIndex
CREATE INDEX "reviews_submissionId_idx" ON "reviews"("submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_enrollmentId_key" ON "certificates"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_publicId_key" ON "certificates"("publicId");

-- CreateIndex
CREATE INDEX "reteach_suggestions_cohortId_status_idx" ON "reteach_suggestions"("cohortId", "status");

-- CreateIndex
CREATE INDEX "enrollments_cohortId_idx" ON "enrollments"("cohortId");

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "cohorts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "cohorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_role_assignments" ADD CONSTRAINT "group_role_assignments_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reteach_suggestions" ADD CONSTRAINT "reteach_suggestions_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "cohorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
