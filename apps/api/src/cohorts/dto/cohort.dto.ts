import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { AiMode } from '../../generated/prisma/client';
import { Sanitize } from '../../common/validation/transforms';

export class CreateCohortDto {
  @IsUUID() institutionId!: string;
  @ApiProperty({ description: 'A published track revision' })
  @IsUUID()
  trackId!: string;
  @Sanitize() @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(8) groupSizeMin?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(10) groupSizeMax?: number;
}

export class UpdateCohortDto {
  @IsOptional() @Sanitize() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(8) groupSizeMin?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(10) groupSizeMax?: number;
}

export class JoinCodeDto {
  @ApiPropertyOptional({ default: 14, minimum: 1, maximum: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  expiresInDays?: number;
}

export class JoinCohortDto {
  @ApiProperty({ example: 'K7QM-3XRT' })
  @IsString()
  @Length(4, 20)
  code!: string;
}

export class AiOverridesDto {
  @ApiProperty({
    description:
      '{ [stepId]: "no_ai" | "hints_only" | "full_ai" | null } (null removes the override)',
    example: { '0193…': 'no_ai' },
  })
  @IsObject()
  overrides!: Record<string, AiMode | null>;
}

export const AI_MODES = Object.values(AiMode);

export class UpdateGroupDto {
  @IsOptional() @Sanitize() @IsString() @Length(1, 80) name?: string;
  @ApiPropertyOptional({
    description: 'WhatsApp/Discord invite link (https); empty string removes it',
  })
  @IsOptional()
  @ValidateIf((_o, v) => v !== '')
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @Length(1, 500)
  externalChatUrl?: string;
}

/** Codes are shown as XXXX-XXXX; accept any case and separators. */
export const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
