import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { InstitutionRole } from '../../generated/prisma/client';
import { LowerTrim, Sanitize } from '../../common/validation/transforms';
import { PageQueryDto } from '../../common/pagination/pagination';

export class CreateInstitutionDto {
  @ApiProperty({ example: 'FAST NUCES Lahore' })
  @Sanitize()
  @IsString()
  @Length(2, 160)
  name!: string;

  @ApiProperty({ example: 'fast-lhr', description: 'lowercase letters, digits, hyphens' })
  @LowerTrim()
  @Matches(/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/)
  slug!: string;
}

export class UpdateMemberRolesDto {
  @ApiProperty({ enum: InstitutionRole, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsEnum(InstitutionRole, { each: true })
  roles!: InstitutionRole[];
}

export class MembersQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: InstitutionRole })
  @IsOptional()
  @IsEnum(InstitutionRole)
  role?: InstitutionRole;
}

export class CreateInvitationDto {
  @ApiProperty({ enum: InstitutionRole })
  @IsEnum(InstitutionRole)
  role!: InstitutionRole;

  @ApiPropertyOptional({ description: 'Omit to create a shareable link invite' })
  @IsOptional()
  @LowerTrim()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 500,
    default: 1,
    description: 'Ignored for email invites (always 1)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  maxUses?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 30, default: 7 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  expiresInDays?: number;
}
