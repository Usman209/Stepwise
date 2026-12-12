import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, Length } from 'class-validator';
import { Locale } from '../../generated/prisma/client';
import { Sanitize } from '../../common/validation/transforms';

export class UpdateMeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Sanitize()
  @IsString()
  @Length(1, 80)
  displayName?: string;

  @ApiPropertyOptional({ enum: Locale })
  @IsOptional()
  @IsEnum(Locale)
  locale?: Locale;

  @ApiPropertyOptional({ description: 'Allow full display name on public certificates' })
  @IsOptional()
  @IsBoolean()
  certNameConsent?: boolean;
}
