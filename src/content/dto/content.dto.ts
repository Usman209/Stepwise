import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AiMode,
  CheckType,
  Locale,
  ToolLevel,
  TrackLevel,
  TrackStatus,
} from '../../generated/prisma/client';
import { LTextLong, LTextMedium, LTextShort } from '../../common/i18n/ltext';
import { Sanitize } from '../../common/validation/transforms';
import { PageQueryDto } from '../../common/pagination/pagination';

// ───────────── Track ─────────────

export class CreateTrackDto {
  @ApiPropertyOptional({
    description: 'Owning institution. Omit for the platform catalog (platform admins only).',
  })
  @IsOptional()
  @IsUUID()
  institutionId?: string;

  @ValidateNested() @Type(() => LTextShort) title!: LTextShort;
  @ValidateNested() @Type(() => LTextMedium) summary!: LTextMedium;

  @ApiProperty({ example: 'DevOps' })
  @Sanitize()
  @IsString()
  @Length(2, 80)
  subject!: string;

  @IsEnum(TrackLevel) level!: TrackLevel;

  @ApiProperty({
    enum: Locale,
    isArray: true,
    description:
      'Languages this track promises. Every listed language must be filled before review.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsEnum(Locale, { each: true })
  languages!: Locale[];

  @ApiPropertyOptional({ enum: AiMode, default: AiMode.hints_only })
  @IsOptional()
  @IsEnum(AiMode)
  defaultAiMode?: AiMode;
}

export class UpdateTrackDto extends PartialType(
  OmitType(CreateTrackDto, ['institutionId'] as const),
) {}

export class ManageTracksQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Omit to list platform-catalog tracks (platform admins)' })
  @IsOptional()
  @IsUUID()
  institutionId?: string;

  @ApiPropertyOptional({ enum: TrackStatus })
  @IsOptional()
  @IsEnum(TrackStatus)
  status?: TrackStatus;
}

export class ReviewCommentDto {
  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Sanitize()
  @IsString()
  @Length(1, 2000)
  comment?: string;
}

export class RequestChangesDto {
  @ApiProperty({ maxLength: 2000, description: 'What the author should change' })
  @Sanitize()
  @IsString()
  @Length(1, 2000)
  comment!: string;
}

// ───────────── Project ─────────────

export class CreateProjectDto {
  @ValidateNested() @Type(() => LTextShort) title!: LTextShort;

  @ApiProperty({ description: 'The real-world goal of the project' })
  @ValidateNested()
  @Type(() => LTextMedium)
  goal!: LTextMedium;
}

export class UpdateProjectDto extends PartialType(CreateProjectDto) {}

export class ReorderDto {
  @ApiProperty({ description: 'All ids, in the new order' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];
}

// ───────────── Step (6-part template) ─────────────

export class PlantedProblemDto {
  @ValidateNested() @Type(() => LTextShort) title!: LTextShort;

  @ApiProperty({ description: 'What the learner will see (error message, broken behaviour)' })
  @ValidateNested()
  @Type(() => LTextMedium)
  symptom!: LTextMedium;

  @ApiProperty({ description: 'Why this happens in real jobs' })
  @ValidateNested()
  @Type(() => LTextMedium)
  realWorldContext!: LTextMedium;
}

export class HintDto {
  @ApiProperty({
    enum: [1, 2, 3],
    description: '1 nudge, 2 direction, 3 near-solution (never the full answer)',
  })
  @IsIn([1, 2, 3])
  level!: 1 | 2 | 3;

  @ValidateNested() @Type(() => LTextMedium) text!: LTextMedium;
}

export class ToolNotesDto {
  @ApiPropertyOptional({ description: 'Free/local tool to use (L1/L2)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => LTextMedium)
  freeAlternative?: LTextMedium;

  @ApiPropertyOptional({ description: 'The paid tool this maps to in industry (L2)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => LTextMedium)
  paidEquivalent?: LTextMedium;

  @ApiPropertyOptional({
    description: 'Safety rules shown before any cloud work (required for L3)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => LTextMedium)
  safetyRules?: LTextMedium[];

  @ApiPropertyOptional({ description: 'A path that needs no credit card (required for L3)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => LTextMedium)
  noCardOption?: LTextMedium;

  @ApiPropertyOptional({ description: 'Recorded walkthrough for L4 content' })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  walkthroughUrl?: string;
}

export class CreateStepDto {
  @ValidateNested() @Type(() => LTextShort) title!: LTextShort;

  @ApiProperty({ description: '1. Task: what to do' })
  @ValidateNested()
  @Type(() => LTextLong)
  task!: LTextLong;

  @ApiPropertyOptional({ type: [PlantedProblemDto], description: '2. Planted problems (0-2)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => PlantedProblemDto)
  plantedProblems?: PlantedProblemDto[];

  @ApiPropertyOptional({ type: [HintDto], description: '4. Hint ladder, ordered by level' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => HintDto)
  hints?: HintDto[];

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 5,
    default: 3,
    description: 'Most hints a learner may use on this step',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  maxHints?: number;

  @ApiProperty({ description: '6. Why: concept explanation, unlocked after the check passes' })
  @ValidateNested()
  @Type(() => LTextLong)
  why!: LTextLong;

  @IsEnum(ToolLevel) toolLevel!: ToolLevel;

  @IsOptional()
  @ValidateNested()
  @Type(() => ToolNotesDto)
  toolNotes?: ToolNotesDto;

  @ApiPropertyOptional({ enum: AiMode, description: 'Overrides the track default' })
  @IsOptional()
  @IsEnum(AiMode)
  aiMode?: AiMode;

  @ApiProperty({ enum: CheckType, description: '5. Check: how success is proven' })
  @IsEnum(CheckType)
  checkType!: CheckType;

  @ApiProperty({
    description: 'Shape depends on checkType (see CheckConfig schemas)',
    type: Object,
  })
  @IsObject()
  checkConfig!: Record<string, unknown>;

  @ApiPropertyOptional({
    type: [String],
    description: 'Teacher-only strings that would reveal the answer',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(2, 200, { each: true })
  solutionMarkers?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  estimatedMinutes?: number;
}

export class UpdateStepDto extends PartialType(CreateStepDto) {}
