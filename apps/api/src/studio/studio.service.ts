import { Injectable } from '@nestjs/common';
import { parseStep, type StepDefinition } from '@stepwise/schema';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { ContentAccessService } from '../content/content-access.service';
import { PrismaService } from '../prisma/prisma.service';

type L = { en: string; ur?: string };

export interface StudioStepVersion {
  id: string;
  version: number;
  publishedAt: string | null;
  createdAt: string;
}

/** Everything the step editor shell needs: where the step sits, its versions, and what the caller may do. */
export interface StudioStepOverview {
  track: { id: string; title: L; status: string; revision: number; institutionId: string | null };
  project: { id: string; title: L; position: number };
  step: { id: string; position: number; title: L; aiGenerated: boolean; humanReviewed: boolean };
  versions: StudioStepVersion[];
  currentPublishedVersionId: string | null;
  /** The newest version's definition (published or draft), validated; null if the step has none yet. */
  latest: { versionId: string; definition: StepDefinition } | null;
  can: { edit: true; publish: boolean };
}

@Injectable()
export class StudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
  ) {}

  async stepOverview(stepId: string, user: AuthUser): Promise<StudioStepOverview> {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    // 404 if the caller cannot see the track, 403 if they can see but not edit (learners).
    const access = await this.access.requireEdit(trackId, user);

    // Versions are tenant-owned: read them under row-level security for the track's tenant.
    return this.prisma.withTenant(access.track.institutionId, async (tx) => {
      const step = await tx.step.findUnique({
        where: { id: stepId },
        select: {
          id: true,
          position: true,
          title: true,
          aiGenerated: true,
          humanReviewedAt: true,
          currentPublishedVersionId: true,
          project: {
            select: {
              id: true,
              title: true,
              position: true,
              track: {
                select: {
                  id: true,
                  title: true,
                  status: true,
                  revision: true,
                  institutionId: true,
                },
              },
            },
          },
          versions: {
            orderBy: { version: 'desc' },
            select: {
              id: true,
              version: true,
              publishedAt: true,
              createdAt: true,
              definition: true,
            },
          },
        },
      });
      if (!step) throw AppException.notFound();
      const newest = step.versions[0];
      return {
        track: { ...step.project.track, title: step.project.track.title as L },
        project: {
          id: step.project.id,
          title: step.project.title as L,
          position: step.project.position,
        },
        step: {
          id: step.id,
          position: step.position,
          title: step.title as L,
          aiGenerated: step.aiGenerated,
          humanReviewed: step.humanReviewedAt !== null,
        },
        versions: step.versions.map((v) => ({
          id: v.id,
          version: v.version,
          publishedAt: v.publishedAt?.toISOString() ?? null,
          createdAt: v.createdAt.toISOString(),
        })),
        currentPublishedVersionId: step.currentPublishedVersionId,
        latest: newest ? { versionId: newest.id, definition: parseStep(newest.definition) } : null,
        can: { edit: true, publish: access.canApprove },
      };
    });
  }
}
