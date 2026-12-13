import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsUUID, ValidateIf } from 'class-validator';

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
