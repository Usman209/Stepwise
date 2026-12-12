import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
  validateSync,
  ValidationError,
} from 'class-validator';
import { CheckType } from '../generated/prisma/client';
import { LTextMedium, LTextShort } from '../common/i18n/ltext';
import { Sanitize } from '../common/validation/transforms';
import { validateCheckConfig } from '../checks/check-configs';
import { CreateProjectDto, CreateStepDto } from '../content/dto/content.dto';

// ───────────── Request ─────────────

export class AiDraftRequestDto {
  @ApiProperty({
    minLength: 20,
    maxLength: 4000,
    description: 'What the track should teach, for whom, with which tools',
  })
  @Sanitize()
  @IsString()
  @Length(20, 4000)
  brief!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 4, default: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  projectCount?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 6, default: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6)
  stepsPerProject?: number;

  @ApiPropertyOptional({
    default: false,
    description: 'Also draft Urdu text (teacher must still review it)',
  })
  @IsOptional()
  @IsBoolean()
  includeUrdu?: boolean;
}

// ───────────── Structured-output JSON Schema ─────────────
// Structured outputs reject min/max constraints, so limits are enforced afterwards by the DTOs below.

type Schema = Record<string, unknown>;
const str: Schema = { type: 'string' };
const int: Schema = { type: 'integer' };
const obj = (
  properties: Record<string, Schema>,
  required: string[] = Object.keys(properties),
): Schema => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});
const arr = (items: Schema): Schema => ({ type: 'array', items });
const lt = obj({ en: str, ur: str }, ['en']);
const enumOf = (values: readonly (string | number)[], type = 'string'): Schema => ({
  type,
  enum: values,
});

const checkConfigSchema = obj(
  {
    quiz: obj({
      questions: arr(
        obj({ prompt: lt, options: arr(lt), correct: arr(int), explanation: lt }, [
          'prompt',
          'options',
          'correct',
        ]),
      ),
      passMark: { type: 'number' },
    }),
    url: obj({ expectStatus: int, expectBodyContains: str, pathHint: str }, ['expectStatus']),
    github: obj({
      rules: arr(
        obj(
          {
            kind: enumOf(['repo_exists', 'file_exists', 'file_absent', 'workflow_passed']),
            path: str,
            workflowFile: str,
          },
          ['kind'],
        ),
      ),
    }),
    evidence: obj({
      reviewer: enumOf(['teacher', 'peer']),
      prompt: lt,
      rubric: arr(lt),
      acceptsFile: { type: 'boolean' },
    }),
    no_ai_test: obj({ assessmentKey: str, timeLimitMinutes: int }),
  },
  [],
);

const stepSchema = obj(
  {
    title: lt,
    task: lt,
    plantedProblems: arr(obj({ title: lt, symptom: lt, realWorldContext: lt })),
    hints: arr(obj({ level: enumOf([1, 2, 3], 'integer'), text: lt })),
    maxHints: int,
    why: lt,
    toolLevel: enumOf(['L1', 'L2', 'L3', 'L4']),
    toolNotes: obj(
      { freeAlternative: lt, paidEquivalent: lt, safetyRules: arr(lt), noCardOption: lt },
      [],
    ),
    checkType: enumOf(['quiz', 'url', 'github', 'evidence', 'no_ai_test']),
    checkConfig: checkConfigSchema,
    solutionMarkers: arr(str),
    estimatedMinutes: int,
  },
  [
    'title',
    'task',
    'plantedProblems',
    'hints',
    'maxHints',
    'why',
    'toolLevel',
    'toolNotes',
    'checkType',
    'checkConfig',
    'solutionMarkers',
    'estimatedMinutes',
  ],
);

export const TRACK_DRAFT_SCHEMA: Schema = obj({
  projects: arr(obj({ title: lt, goal: lt, steps: arr(stepSchema) })),
});

// ───────────── Validation of model output ─────────────

class DraftStepDto extends OmitType(CreateStepDto, ['checkConfig', 'aiMode'] as const) {
  /** One key per check type; only the key matching checkType is used. */
  @IsObject() checkConfig!: Partial<Record<CheckType, unknown>>;
}

class DraftProjectDto {
  @ValidateNested() @Type(() => LTextShort) title!: LTextShort;
  @ValidateNested() @Type(() => LTextMedium) goal!: LTextMedium;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => DraftStepDto)
  steps!: DraftStepDto[];
}

class TrackDraftDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => DraftProjectDto)
  projects!: DraftProjectDto[];
}

export interface ParsedDraft {
  projects: (CreateProjectDto & { steps: CreateStepDto[] })[];
}

export interface DraftIssue {
  path: string;
  issues: string[];
}

function flatten(errors: ValidationError[], parent = ''): DraftIssue[] {
  return errors.flatMap((e) => {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const own = e.constraints ? [{ path, issues: Object.keys(e.constraints) }] : [];
    return [...own, ...flatten(e.children ?? [], path)];
  });
}

/**
 * Validates model output with the same rules as manual authoring. All-or-nothing:
 * any invalid step rejects the whole draft so the teacher never gets half a track.
 */
export function parseDraft(
  raw: unknown,
  limits: { projectCount: number; stepsPerProject: number },
): { ok: true; draft: ParsedDraft } | { ok: false; issues: DraftIssue[] } {
  const dto = plainToInstance(TrackDraftDto, raw);
  const issues = flatten(validateSync(dto, { whitelist: true, forbidNonWhitelisted: false }));
  if (issues.length) return { ok: false, issues };

  const projects: ParsedDraft['projects'] = [];
  dto.projects.slice(0, limits.projectCount).forEach((p, pi) => {
    const steps: CreateStepDto[] = [];
    p.steps.slice(0, limits.stepsPerProject).forEach((s, si) => {
      const cfg = validateCheckConfig(s.checkType, s.checkConfig?.[s.checkType]);
      if (!cfg.ok) {
        cfg.issues.forEach((i) =>
          issues.push({
            path: `projects.${pi}.steps.${si}.checkConfig.${s.checkType}.${i.path}`,
            issues: i.issues,
          }),
        );
        return;
      }
      const { checkConfig: _ignored, ...rest } = s;
      steps.push({ ...rest, checkConfig: cfg.value });
    });
    projects.push({ title: p.title, goal: p.goal, steps });
  });
  return issues.length ? { ok: false, issues } : { ok: true, draft: { projects } };
}
