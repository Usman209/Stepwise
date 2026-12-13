import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { SCHEMA_VERSION, StepDefinition } from '@stepwise/schema';
import type { AuthUser } from '../common/decorators/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { AuditService } from '../audit/audit.service';
import { ContentAccessService } from '../content/content-access.service';
import { isEditable } from '../content/content-policy';
import { createVersionFromLegacy, legacyFromRow } from '../content/legacy-version';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { TenantTx } from '../prisma/tenant';
import { PoolSummary, QuestionBankService } from './question-bank.service';

type L = { en: string; ur?: string };

/** One problem in a step definition, by dotted path (e.g. "handIn.0.prompt.en"). */
export interface DefinitionIssue {
  path: string;
  message: string;
}

export interface StudioStepVersion {
  id: string;
  version: number;
  publishedAt: string | null;
  createdAt: string;
}

/** Everything the step editor needs: where the step sits, its versions, and what the caller may do. */
export interface StudioStepOverview {
  track: { id: string; title: L; status: string; revision: number; institutionId: string | null };
  project: { id: string; title: L; position: number };
  step: { id: string; position: number; title: L; aiGenerated: boolean; humanReviewed: boolean };
  versions: StudioStepVersion[];
  currentPublishedVersionId: string | null;
  /**
   * The newest version. Published versions are always valid; a draft may be incomplete
   * (`issues` lists what still has to be fixed before it can be published).
   */
  latest: {
    versionId: string;
    published: boolean;
    definition: unknown;
    issues: DefinitionIssue[];
  } | null;
  /** Rubrics of this track a step can be bound to, with their criteria for a preview. */
  rubrics: {
    id: string;
    title: L;
    version: number;
    criteria: { id: string; label: L; maxPoints: number }[];
  }[];
  /** Question pools a quiz can draw from: the track's institution's, then the platform's. */
  pools: PoolSummary[];
  /** The track is a draft and the caller may edit it. */
  editable: boolean;
  can: { edit: true; publish: boolean };
}

const AI_TO_LEGACY = {
  practice_full: 'full_ai',
  graded_hint: 'hints_only',
  disabled: 'no_ai',
} as const;
const HANDIN_TO_LEGACY_CHECK = {
  multiple_choice: 'quiz',
  github_repo: 'github',
  link: 'url',
} as const;

export function definitionIssues(definition: unknown): DefinitionIssue[] {
  const r = StepDefinition.safeParse(definition);
  return r.success
    ? []
    : r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

@Injectable()
export class StudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ContentAccessService,
    private readonly audit: AuditService,
    private readonly bank: QuestionBankService,
  ) {}

  async stepOverview(stepId: string, user: AuthUser): Promise<StudioStepOverview> {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    // 404 if the caller cannot see the track, 403 if they can see but not edit (learners).
    const access = await this.access.requireEdit(trackId, user);

    // Versions and rubrics are tenant-owned: read them under row-level security for the track's tenant.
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
      const pools = await this.bank.pickable(tx, access.track.institutionId);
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
        latest: newest
          ? {
              versionId: newest.id,
              published: newest.publishedAt !== null,
              definition: newest.definition,
              issues: await this.contextIssues(tx, trackId, newest.definition, pools),
            }
          : null,
        rubrics: await this.trackRubrics(tx, trackId),
        pools,
        editable: isEditable(access.track.status),
        can: { edit: true, publish: access.canApprove },
      };
    });
  }

  /** What the editor needs to build a new step in this track: its rubrics and the pickable pools. */
  async editorContext(
    trackId: string,
    user: AuthUser,
  ): Promise<Pick<StudioStepOverview, 'rubrics' | 'pools'>> {
    const access = await this.access.requireEdit(trackId, user);
    return this.prisma.withTenant(access.track.institutionId, async (tx) => ({
      rubrics: await this.trackRubrics(tx, trackId),
      pools: await this.bank.pickable(tx, access.track.institutionId),
    }));
  }

  /**
   * Saves the step's draft: updates the unpublished newest version, or adds one after the
   * published newest. `baseVersionId` is the newest version the editor loaded (optimistic lock).
   * Incomplete drafts are allowed; publishing (7a.10) requires a valid definition.
   */
  async saveDraft(
    stepId: string,
    input: { baseVersionId: string | null; definition: Record<string, unknown> },
    user: AuthUser,
  ): Promise<StudioStepOverview> {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    const tenantId = await this.tenantOfTrack(trackId);
    const definition = normalizeDraft(input.definition, stepId);

    await this.prisma.withTenant(tenantId, async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const newest = await tx.stepVersion.findFirst({
        where: { stepId },
        orderBy: { version: 'desc' },
        select: { id: true, version: true, publishedAt: true, definition: true },
      });
      if ((newest?.id ?? null) !== input.baseVersionId) {
        // A retry of a save that already went through is not a conflict.
        const sameDraft = newest && !newest.publishedAt && sameJson(newest.definition, definition);
        if (!sameDraft) throw new AppException('STEP_VERSION_CONFLICT', HttpStatus.CONFLICT);
        return;
      }
      const json = definition as Prisma.InputJsonValue;
      let versionId: string;
      if (newest && !newest.publishedAt) {
        await tx.stepVersion.update({ where: { id: newest.id }, data: { definition: json } });
        versionId = newest.id;
      } else {
        const created = await tx.stepVersion.create({
          data: { stepId, tenantId, version: (newest?.version ?? 0) + 1, definition: json },
        });
        versionId = created.id;
      }
      await this.syncListTitle(tx, stepId, definition);
      await this.audit.log(
        {
          actorId: user.id,
          action: 'step.draft_saved',
          subjectType: 'step',
          subjectId: stepId,
          tenantId,
          meta: { versionId },
        },
        tx,
      );
    });
    return this.stepOverview(stepId, user);
  }

  /** Adds a step (at the end of the project) whose content lives in a draft version. */
  async createStep(
    projectId: string,
    input: { definition: Record<string, unknown> },
    user: AuthUser,
  ): Promise<StudioStepOverview> {
    const trackId = await this.access.trackIdOfProject(projectId);
    const tenantId = await this.tenantOfTrack(trackId);
    const stepId = randomUUID();
    const definition = normalizeDraft(input.definition, stepId);

    await this.prisma.withTenant(tenantId, async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      const last = await tx.step.aggregate({ where: { projectId }, _max: { position: true } });
      await tx.step.create({
        data: {
          id: stepId,
          projectId,
          position: (last._max.position ?? -1) + 1,
          ...legacyColumns(definition),
        },
      });
      await tx.stepVersion.create({
        data: { stepId, tenantId, version: 1, definition: definition as Prisma.InputJsonValue },
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'step.created',
          subjectType: 'step',
          subjectId: stepId,
          tenantId,
        },
        tx,
      );
    });
    return this.stepOverview(stepId, user);
  }

  /**
   * For a step made before Phase 7 (no versions yet): its first draft, converted from the
   * legacy config. Idempotent: a step that already has versions is returned unchanged.
   */
  async startFromLegacy(stepId: string, user: AuthUser): Promise<StudioStepOverview> {
    const { trackId } = await this.access.trackIdOfStep(stepId);
    const tenantId = await this.tenantOfTrack(trackId);
    await this.prisma.withTenant(tenantId, async (tx) => {
      await this.access.lockForEdit(tx, trackId, user);
      if (await tx.stepVersion.count({ where: { stepId } })) return;
      const step = await tx.step.findUniqueOrThrow({
        where: { id: stepId },
        include: {
          project: { select: { track: { select: { level: true, defaultAiMode: true } } } },
        },
      });
      await createVersionFromLegacy(tx, {
        legacy: legacyFromRow(step),
        stepId,
        trackId,
        tenantId,
        trackLevel: step.project.track.level,
        trackDefaultAiMode: step.project.track.defaultAiMode,
        userId: user.id,
        publishedAt: null,
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'step.draft_from_legacy',
          subjectType: 'step',
          subjectId: stepId,
          tenantId,
        },
        tx,
      );
    });
    return this.stepOverview(stepId, user);
  }

  private async tenantOfTrack(trackId: string): Promise<string | null> {
    const t = await this.prisma.track.findUnique({
      where: { id: trackId },
      select: { institutionId: true },
    });
    if (!t) throw AppException.notFound();
    return t.institutionId;
  }

  private async trackRubrics(tx: TenantTx, trackId: string) {
    const rows = await tx.rubric.findMany({
      where: { trackId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          select: { version: true, definition: true },
        },
      },
    });
    return rows
      .filter((r) => r.versions.length)
      .map((r) => {
        const def = r.versions[0].definition as {
          title?: L;
          criteria?: { id: string; label: L; maxPoints: number }[];
        };
        return {
          id: r.id,
          title: def.title ?? { en: '' },
          version: r.versions[0].version,
          criteria: (def.criteria ?? []).map((c) => ({
            id: c.id,
            label: c.label,
            maxPoints: c.maxPoints,
          })),
        };
      });
  }

  /**
   * Schema problems plus those the schema cannot see: the rubric must belong to this track, and a
   * quiz's question pool must be one this step can use, holding at least as many questions as it draws.
   */
  private async contextIssues(
    tx: TenantTx,
    trackId: string,
    definition: unknown,
    pools: PoolSummary[],
  ) {
    const issues = definitionIssues(definition);
    const has = (path: string) =>
      issues.some((i) => i.path === path || i.path.startsWith(`${path}.`));
    const rubricId = (definition as { rubricId?: unknown } | null)?.rubricId;
    if (typeof rubricId === 'string' && !has('rubricId')) {
      const found = await tx.rubric.count({ where: { id: rubricId, trackId } }).catch(() => 0);
      if (!found) issues.push({ path: 'rubricId', message: 'Pick a rubric from this track' });
    }
    const handIn = (definition as { handIn?: unknown } | null)?.handIn;
    (Array.isArray(handIn) ? (handIn as unknown[]) : []).forEach((h, i) => {
      const draw = (h as { fromBank?: { poolId?: unknown; count?: unknown } } | null)?.fromBank;
      const path = `handIn.${i}.fromBank`;
      if (!draw || typeof draw.poolId !== 'string' || has(path)) return;
      const pool = pools.find((p) => p.id === draw.poolId);
      if (!pool) issues.push({ path: `${path}.poolId`, message: 'Pick a question pool' });
      else if (typeof draw.count === 'number' && draw.count > pool.questionCount)
        issues.push({
          path: `${path}.count`,
          message: `The pool has only ${pool.questionCount} question(s)`,
        });
    });
    return issues;
  }

  /** Track and project pages list steps by the legacy title column; keep it in step with the draft. */
  private async syncListTitle(tx: TenantTx, stepId: string, definition: Record<string, unknown>) {
    const title = validTitle(definition.title);
    if (title) await tx.step.update({ where: { id: stepId }, data: { title } });
  }
}

/**
 * Plain JSON only; identity fields are set by the server, never the client. Size is capped by the
 * API's JSON body limit (100 KB), well above a full step.
 */
function normalizeDraft(raw: Record<string, unknown>, stepId: string): Record<string, unknown> {
  const plain = JSON.parse(
    JSON.stringify({ ...raw, schemaVersion: SCHEMA_VERSION, id: stepId }),
  ) as Record<string, unknown>;
  // A complete draft is stored in its canonical form (defaults filled in).
  const parsed = StepDefinition.safeParse(plain);
  return parsed.success
    ? (JSON.parse(JSON.stringify(parsed.data)) as Record<string, unknown>)
    : plain;
}

function sameJson(a: unknown, b: unknown) {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

function validTitle(v: unknown): L | null {
  const t = v as Partial<L> | null;
  return t && typeof t.en === 'string' && t.en.trim() && t.en.length <= 200 ? (t as L) : null;
}

/**
 * Legacy columns are still NOT NULL. Steps created in the studio fill them from the draft so
 * listings work; their real content is the version. (The learner pages move to versions at the
 * end of 7a; until then such steps have no legacy check.)
 */
function legacyColumns(def: Record<string, unknown>) {
  const handIn = Array.isArray(def.handIn) ? (def.handIn as { type?: string }[]) : [];
  const first = handIn[0]?.type as keyof typeof HANDIN_TO_LEGACY_CHECK | undefined;
  const checkType =
    def.type === 'no_ai_test'
      ? 'no_ai_test'
      : ((first && HANDIN_TO_LEGACY_CHECK[first]) ?? 'evidence');
  const aiMode = AI_TO_LEGACY[def.aiMode as keyof typeof AI_TO_LEGACY] ?? null;
  const toolLevel = ['L1', 'L2', 'L3', 'L4'].includes(def.toolLevel as string)
    ? (def.toolLevel as 'L1')
    : 'L1';
  return {
    title: (validTitle(def.title) ?? { en: 'Untitled step' }) as Prisma.InputJsonValue,
    task: (def.instructions ?? { en: '' }) as Prisma.InputJsonValue,
    why: (def.why ?? { en: '' }) as Prisma.InputJsonValue,
    toolLevel,
    aiMode,
    checkType,
    checkConfig: {},
  } satisfies Omit<Prisma.StepUncheckedCreateInput, 'projectId' | 'position'>;
}
