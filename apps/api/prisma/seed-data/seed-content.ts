import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { CreateProjectDto, CreateStepDto } from '../../src/content/dto/content.dto';
import { stepCreateData } from '../../src/content/curriculum.service';
import { convertLegacyStep } from '../../src/content/legacy-step';
import { parseRubric, parseStep } from '@stepwise/schema';
import { DEPLOY_TRACK_ID, deployProjects, deployTrack } from './deploy-first-app';

/** Fails loudly if seed content would not pass the API's own validation. */
export function assertSeedContentValid() {
  const problems: string[] = [];
  deployProjects.forEach((p, pi) => {
    const { steps, ...project } = p;
    validateSync(plainToInstance(CreateProjectDto, project), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).forEach((e) => problems.push(`project ${pi}: ${e.property}`));
    steps.forEach((s, si) => {
      validateSync(plainToInstance(CreateStepDto, s), {
        whitelist: true,
        forbidNonWhitelisted: true,
      }).forEach((e) => problems.push(`project ${pi} step ${si}: ${e.property}`));
    });
  });
  if (problems.length) throw new Error(`Seed content is invalid:\n  ${problems.join('\n  ')}`);
}

/**
 * Seeds "Deploy your first app" into the platform catalog. Idempotent (skips if present).
 * By default it is a draft with every step marked AI-generated and unreviewed: a teacher
 * must review each step and approve the track. `autoPublish` (development only) skips that review.
 */
export async function seedDeployTrack(
  prisma: PrismaClient,
  adminId: string,
  opts: { autoPublish: boolean },
) {
  const existing = await prisma.track.findUnique({
    where: { id: DEPLOY_TRACK_ID },
    select: { status: true },
  });
  if (existing) return { created: false, status: existing.status };
  assertSeedContentValid();

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.track.create({
      data: {
        id: DEPLOY_TRACK_ID,
        lineageId: DEPLOY_TRACK_ID,
        institutionId: null,
        ...deployTrack,
        title: deployTrack.title,
        summary: deployTrack.summary,
        origin: 'ai_draft',
        createdById: adminId,
      },
    });
    for (const [position, p] of deployProjects.entries()) {
      const project = await tx.project.create({
        data: {
          trackId: DEPLOY_TRACK_ID,
          position,
          title: p.title as unknown as Prisma.InputJsonValue,
          goal: p.goal as unknown as Prisma.InputJsonValue,
        },
      });
      for (const [i, s] of p.steps.entries()) {
        const step = await tx.step.create({
          data: {
            ...stepCreateData(s, project.id, i, true),
            ...(opts.autoPublish ? { humanReviewedAt: now, humanReviewedById: adminId } : {}),
          },
        });
        await seedStepVersion(tx, s, step.id, adminId, opts.autoPublish ? now : null);
      }
    }
    if (opts.autoPublish) {
      await tx.track.update({
        where: { id: DEPLOY_TRACK_ID },
        data: { status: 'published', submittedAt: now, publishedAt: now },
      });
      await tx.contentReview.createMany({
        data: [
          {
            trackId: DEPLOY_TRACK_ID,
            actorId: adminId,
            action: 'submit',
            fromStatus: 'draft',
            toStatus: 'in_review',
            comment: 'Seeded (SEED_AUTO_PUBLISH, development only)',
          },
          {
            trackId: DEPLOY_TRACK_ID,
            actorId: adminId,
            action: 'approve',
            fromStatus: 'in_review',
            toStatus: 'published',
            comment: 'Auto-approved by the seed for local development. Not reviewed by a teacher.',
          },
        ],
      });
    }
  });
  return { created: true, status: opts.autoPublish ? 'published' : 'draft' };
}

/**
 * Phase 7: v1 of the step's definition (and of its rubric, for reviewed steps), converted from
 * the legacy config and validated by @stepwise/schema. Published only when the track is.
 */
async function seedStepVersion(
  tx: Prisma.TransactionClient,
  legacy: CreateStepDto,
  stepId: string,
  adminId: string,
  publishedAt: Date | null,
) {
  const rubricRow =
    legacy.checkType === 'evidence'
      ? await tx.rubric.create({ data: { trackId: DEPLOY_TRACK_ID, tenantId: null } })
      : null;
  const { definition, rubric } = convertLegacyStep(legacy, {
    stepId,
    trackLevel: deployTrack.level,
    trackDefaultAiMode: deployTrack.defaultAiMode,
    rubricId: rubricRow?.id,
  });
  if (rubricRow && rubric) {
    await tx.rubricVersion.create({
      data: {
        rubricId: rubricRow.id,
        version: 1,
        definition: parseRubric(rubric),
        createdById: adminId,
      },
    });
  }
  const version = await tx.stepVersion.create({
    data: {
      stepId,
      version: 1,
      definition: parseStep(definition),
      ...(publishedAt ? { publishedAt, publishedById: adminId } : {}),
    },
  });
  if (publishedAt) {
    await tx.step.update({
      where: { id: stepId },
      data: { currentPublishedVersionId: version.id },
    });
  }
}
