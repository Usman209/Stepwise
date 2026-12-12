-- CreateEnum
CREATE TYPE "TrackStatus" AS ENUM ('draft', 'in_review', 'published', 'archived');

-- CreateEnum
CREATE TYPE "TrackLevel" AS ENUM ('beginner', 'intermediate', 'advanced');

-- CreateEnum
CREATE TYPE "AiMode" AS ENUM ('no_ai', 'hints_only', 'full_ai');

-- CreateEnum
CREATE TYPE "ToolLevel" AS ENUM ('L1', 'L2', 'L3', 'L4');

-- CreateEnum
CREATE TYPE "CheckType" AS ENUM ('quiz', 'url', 'github', 'evidence', 'no_ai_test');

-- CreateEnum
CREATE TYPE "ContentOrigin" AS ENUM ('human', 'ai_draft', 'mixed');

-- CreateEnum
CREATE TYPE "ContentReviewAction" AS ENUM ('submit', 'approve', 'request_changes', 'archive', 'revise');

-- CreateEnum
CREATE TYPE "AiJobStatus" AS ENUM ('queued', 'running', 'succeeded', 'failed');

-- CreateTable
CREATE TABLE "tracks" (
    "id" UUID NOT NULL,
    "institutionId" UUID,
    "lineageId" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "revisionOfId" UUID,
    "title" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "subject" VARCHAR(80) NOT NULL,
    "level" "TrackLevel" NOT NULL,
    "languages" "Locale"[],
    "status" "TrackStatus" NOT NULL DEFAULT 'draft',
    "origin" "ContentOrigin" NOT NULL DEFAULT 'human',
    "defaultAiMode" "AiMode" NOT NULL DEFAULT 'hints_only',
    "createdById" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" JSONB NOT NULL,
    "goal" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "steps" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" JSONB NOT NULL,
    "task" JSONB NOT NULL,
    "plantedProblems" JSONB NOT NULL DEFAULT '[]',
    "hints" JSONB NOT NULL DEFAULT '[]',
    "maxHints" INTEGER NOT NULL DEFAULT 3,
    "why" JSONB NOT NULL,
    "toolLevel" "ToolLevel" NOT NULL,
    "toolNotes" JSONB NOT NULL DEFAULT '{}',
    "aiMode" "AiMode",
    "checkType" "CheckType" NOT NULL,
    "checkConfig" JSONB NOT NULL,
    "solutionMarkers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "estimatedMinutes" INTEGER,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "humanReviewedAt" TIMESTAMP(3),
    "humanReviewedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_reviews" (
    "id" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" "ContentReviewAction" NOT NULL,
    "fromStatus" "TrackStatus" NOT NULL,
    "toStatus" "TrackStatus" NOT NULL,
    "comment" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_draft_jobs" (
    "id" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "status" "AiJobStatus" NOT NULL DEFAULT 'queued',
    "input" JSONB NOT NULL,
    "result" JSONB,
    "error" JSONB,
    "provider" VARCHAR(40),
    "model" VARCHAR(80),
    "promptKey" VARCHAR(80),
    "promptVersion" INTEGER,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_draft_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prompt_versions" (
    "id" UUID NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "version" INTEGER NOT NULL,
    "template" TEXT NOT NULL,
    "notes" VARCHAR(500),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prompt_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tracks_institutionId_status_idx" ON "tracks"("institutionId", "status");

-- CreateIndex
CREATE INDEX "tracks_status_idx" ON "tracks"("status");

-- CreateIndex
CREATE UNIQUE INDEX "tracks_lineageId_revision_key" ON "tracks"("lineageId", "revision");

-- CreateIndex
CREATE INDEX "projects_trackId_position_idx" ON "projects"("trackId", "position");

-- CreateIndex
CREATE INDEX "steps_projectId_position_idx" ON "steps"("projectId", "position");

-- CreateIndex
CREATE INDEX "content_reviews_trackId_createdAt_idx" ON "content_reviews"("trackId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_draft_jobs_trackId_createdAt_idx" ON "ai_draft_jobs"("trackId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "prompt_versions_key_version_key" ON "prompt_versions"("key", "version");

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_revisionOfId_fkey" FOREIGN KEY ("revisionOfId") REFERENCES "tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "steps" ADD CONSTRAINT "steps_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_draft_jobs" ADD CONSTRAINT "ai_draft_jobs_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_draft_jobs" ADD CONSTRAINT "ai_draft_jobs_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: invariants Prisma's schema language cannot express.
-- At most one published revision per lineage.
CREATE UNIQUE INDEX "tracks_one_published_per_lineage" ON "tracks"("lineageId") WHERE "status" = 'published';
-- At most one open (draft or in review) revision per lineage.
CREATE UNIQUE INDEX "tracks_one_open_revision_per_lineage" ON "tracks"("lineageId") WHERE "status" IN ('draft', 'in_review');
