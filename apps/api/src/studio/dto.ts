import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional, IsUUID, ValidateIf } from 'class-validator';

export class SaveDraftDto {
  @ApiPropertyOptional({
    nullable: true,
    description:
      'Newest version id the editor loaded (null if the step had none). Stale ids get 409.',
  })
  @ValidateIf((d: SaveDraftDto) => d.baseVersionId !== null)
  @IsUUID()
  baseVersionId!: string | null;

  @ApiProperty({
    type: Object,
    description:
      'StepDefinition draft; may be incomplete. id and schemaVersion are set by the server.',
  })
  @IsObject()
  definition!: Record<string, unknown>;
}

export class CreateStudioStepDto {
  @ApiProperty({
    type: Object,
    description: 'StepDefinition draft for the new step; may be incomplete.',
  })
  @IsObject()
  definition!: Record<string, unknown>;
}

export class PoolsQueryDto {
  @ApiPropertyOptional({ description: 'Institution whose pools to list; omit for platform pools.' })
  @IsOptional()
  @IsUUID()
  institutionId?: string;
}

export class CreatePoolDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'Owning institution; null for the platform.',
  })
  @ValidateIf((d: CreatePoolDto) => d.institutionId != null)
  @IsUUID()
  institutionId?: string | null;

  @ApiProperty({ type: Object, description: 'Localized title: { en, ur? }' })
  @IsObject()
  title!: Record<string, unknown>;
}

export class RenamePoolDto {
  @ApiProperty({ type: Object, description: 'Localized title: { en, ur? }' })
  @IsObject()
  title!: Record<string, unknown>;
}

export class PoolQuestionDto {
  @ApiProperty({
    type: Object,
    description:
      'BankQuestion: prompt, options, multiSelect, correct, explanation. Must be complete.',
  })
  @IsObject()
  question!: Record<string, unknown>;
}
