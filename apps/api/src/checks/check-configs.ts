import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
  validateSync,
  ValidationError,
} from 'class-validator';
import { CheckType } from '../generated/prisma/client';
import { LTextLong, LTextMedium, LTextShort } from '../common/i18n/ltext';

/*
 * Configuration schema for each check type. Authoring validates against these;
 * the check runner (Phase 4) consumes the validated shapes.
 */

export class QuizQuestionDto {
  @ValidateNested() @Type(() => LTextMedium) prompt!: LTextMedium;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => LTextShort)
  options!: LTextShort[];

  @ApiProperty({ description: 'Zero-based indices of correct options' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(5, { each: true })
  correct!: number[];

  @IsOptional() @ValidateNested() @Type(() => LTextMedium) explanation?: LTextMedium;
}

export class QuizConfigDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionDto)
  questions!: QuizQuestionDto[];

  @ApiProperty({ description: 'Fraction of questions that must be correct (0-1)', example: 0.8 })
  @IsNumber()
  @Min(0)
  @Max(1)
  passMark!: number;
}

export class UrlConfigDto {
  @IsInt() @Min(100) @Max(599) expectStatus = 200;

  @ApiPropertyOptional({ description: 'Text the response body must contain (first 64 KB checked)' })
  @IsOptional()
  @IsString()
  @Length(1, 200)
  expectBodyContains?: string;

  @ApiPropertyOptional({
    example: '/health',
    description: 'Path the learner should submit; shown as a hint',
  })
  @IsOptional()
  @Matches(/^\/[\w\-./]{0,199}$/)
  pathHint?: string;
}

export const GITHUB_RULE_KINDS = [
  'repo_exists',
  'file_exists',
  'file_absent',
  'workflow_passed',
] as const;
export type GithubRuleKind = (typeof GITHUB_RULE_KINDS)[number];

export class GithubRuleDto {
  @IsIn(GITHUB_RULE_KINDS) kind!: GithubRuleKind;

  @ValidateIf((r: GithubRuleDto) => r.kind === 'file_exists' || r.kind === 'file_absent')
  @Matches(/^[\w\-.][\w\-./]{0,199}$/, { message: 'path must be a relative repo path' })
  path?: string;

  @ValidateIf((r: GithubRuleDto) => r.kind === 'workflow_passed')
  @Matches(/^\.github\/workflows\/[\w\-.]+\.ya?ml$/)
  workflowFile?: string;
}

export class GithubConfigDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => GithubRuleDto)
  rules!: GithubRuleDto[];
}

export class EvidenceConfigDto {
  @IsIn(['teacher', 'peer']) reviewer!: 'teacher' | 'peer';

  @ApiProperty({ description: 'What the learner must submit' })
  @ValidateNested()
  @Type(() => LTextLong)
  prompt!: LTextLong;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => LTextMedium)
  rubric!: LTextMedium[];

  @IsBoolean() acceptsFile!: boolean;
}

export class NoAiTestConfigDto {
  @ApiProperty({
    description: 'Key of the individual no-AI assessment (bound in Phase 5)',
    example: 'deploy-fix-broken-setup',
  })
  @Matches(/^[a-z0-9][a-z0-9-]{1,79}$/)
  assessmentKey!: string;

  @IsInt() @Min(5) @Max(240) timeLimitMinutes!: number;
}

export const CHECK_CONFIG_CLASSES = {
  quiz: QuizConfigDto,
  url: UrlConfigDto,
  github: GithubConfigDto,
  evidence: EvidenceConfigDto,
  no_ai_test: NoAiTestConfigDto,
} satisfies Record<CheckType, new () => object>;

export type CheckConfigFor<T extends CheckType> = InstanceType<(typeof CHECK_CONFIG_CLASSES)[T]>;

export interface ConfigIssue {
  path: string;
  issues: string[];
}

function flatten(errors: ValidationError[], parent = ''): ConfigIssue[] {
  return errors.flatMap((e) => {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const own = e.constraints ? [{ path, issues: Object.keys(e.constraints) }] : [];
    return [...own, ...flatten(e.children ?? [], path)];
  });
}

/** Validates raw JSON against the schema for `type`. Returns the normalized config or a list of issues. */
export function validateCheckConfig(
  type: CheckType,
  raw: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; issues: ConfigIssue[] } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, issues: [{ path: '', issues: ['isObject'] }] };
  }
  const instance = plainToInstance(CHECK_CONFIG_CLASSES[type] as new () => object, raw);
  const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
  const issues = flatten(errors);

  if (type === 'quiz') {
    (instance as QuizConfigDto).questions?.forEach((q, i) => {
      if (q.correct?.some((c) => c >= (q.options?.length ?? 0))) {
        issues.push({ path: `questions.${i}.correct`, issues: ['indexOutOfRange'] });
      }
    });
  }
  if (issues.length) return { ok: false, issues };
  // Round-trip through JSON to store a plain object (no class instances) in JSONB.
  return { ok: true, value: JSON.parse(JSON.stringify(instance)) as Record<string, unknown> };
}
