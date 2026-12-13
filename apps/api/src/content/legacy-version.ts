import { parseRubric, parseStep } from '@stepwise/schema';
import type { Prisma } from '../generated/prisma/client';
import { convertLegacyStep, type ConvertOptions, type LegacyStep } from './legacy-step';

type Db = Prisma.TransactionClient;
type Row = {
  title: unknown;
  task: unknown;
  plantedProblems: unknown;
  hints: unknown;
  maxHints: number;
  why: unknown;
  toolLevel: LegacyStep['toolLevel'];
  toolNotes: unknown;
  aiMode: LegacyStep['aiMode'] | null;
  checkType: LegacyStep['checkType'];
  checkConfig: unknown;
  solutionMarkers: string[];
  estimatedMinutes: number | null;
};

/** A `steps` row (legacy columns) as the converter's input. */
export function legacyFromRow(row: Row): LegacyStep {
  const notes = row.toolNotes as LegacyStep['toolNotes'] | null;
  return {
    title: row.title as LegacyStep['title'],
    task: row.task as LegacyStep['task'],
    plantedProblems: row.plantedProblems as LegacyStep['plantedProblems'],
    hints: row.hints as LegacyStep['hints'],
    maxHints: row.maxHints,
    why: row.why as LegacyStep['why'],
    toolLevel: row.toolLevel,
    // Stored as {} when the step has none.
    toolNotes: notes && Object.keys(notes).length ? notes : undefined,
    aiMode: row.aiMode ?? undefined,
    checkType: row.checkType,
    checkConfig: row.checkConfig as Record<string, unknown>,
    solutionMarkers: row.solutionMarkers,
    estimatedMinutes: row.estimatedMinutes ?? undefined,
  };
}

/**
 * Version 1 of a step converted from its legacy config (plus its rubric, for reviewed steps),
 * validated by @stepwise/schema. `publishedAt` null makes it an editable draft.
 */
export async function createVersionFromLegacy(
  db: Db,
  input: {
    legacy: LegacyStep;
    stepId: string;
    trackId: string;
    tenantId: string | null;
    trackLevel: ConvertOptions['trackLevel'];
    trackDefaultAiMode: ConvertOptions['trackDefaultAiMode'];
    userId: string;
    publishedAt: Date | null;
  },
) {
  const rubricRow =
    input.legacy.checkType === 'evidence'
      ? await db.rubric.create({ data: { trackId: input.trackId, tenantId: input.tenantId } })
      : null;
  const { definition, rubric } = convertLegacyStep(input.legacy, {
    stepId: input.stepId,
    trackLevel: input.trackLevel,
    trackDefaultAiMode: input.trackDefaultAiMode,
    rubricId: rubricRow?.id,
  });
  if (rubricRow && rubric) {
    await db.rubricVersion.create({
      data: {
        rubricId: rubricRow.id,
        tenantId: input.tenantId,
        version: 1,
        definition: parseRubric(rubric),
        createdById: input.userId,
      },
    });
  }
  const version = await db.stepVersion.create({
    data: {
      stepId: input.stepId,
      tenantId: input.tenantId,
      version: 1,
      definition: parseStep(definition),
      ...(input.publishedAt ? { publishedAt: input.publishedAt, publishedById: input.userId } : {}),
    },
  });
  if (input.publishedAt) {
    await db.step.update({
      where: { id: input.stepId },
      data: { currentPublishedVersionId: version.id },
    });
  }
  return version;
}
