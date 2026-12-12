import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { Locale } from '../../generated/prisma/client';
import { LowerTrim, Sanitize } from '../../common/validation/transforms';

export class RegisterDto {
  @ApiProperty({ example: 'ali@example.com' })
  @LowerTrim()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 10, maxLength: 128 })
  @IsString()
  @Length(10, 128)
  password!: string;

  @ApiProperty({ example: 'Ali', description: 'Shown to teachers and group members' })
  @Sanitize()
  @IsString()
  @Length(1, 80)
  displayName!: string;

  @ApiPropertyOptional({ enum: Locale, default: Locale.en })
  @IsOptional()
  @IsEnum(Locale)
  locale?: Locale;

  @ApiPropertyOptional({ description: 'Invitation token; joins the institution on sign-up' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  inviteToken?: string;
}

export class LoginDto {
  @ApiProperty()
  @LowerTrim()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 128)
  password!: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  refreshToken!: string;
}

export class ExchangeCodeDto {
  @ApiProperty({ description: 'One-time code from the Google login redirect' })
  @IsString()
  @Length(20, 200)
  code!: string;
}
