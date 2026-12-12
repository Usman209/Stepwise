import { Body, Controller, Delete, Get, Header, HttpCode } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { DELETE_CONFIRMATION, PrivacyService } from './privacy.service';

class DeleteAccountDto {
  @ApiPropertyOptional({ description: 'Your password (accounts with a password)' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  @ApiPropertyOptional({ description: `Google-only accounts: type "${DELETE_CONFIRMATION}"` })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  confirmation?: string;
}

@ApiTags('privacy')
@ApiBearerAuth()
@Controller('me')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('export')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Header('Content-Disposition', 'attachment; filename="stepwise-export.json"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Download all your data as JSON' })
  export(@CurrentUser() user: AuthUser) {
    return this.privacy.export(user);
  }

  @Get('access-log')
  @ApiOperation({ summary: 'Which staff viewed your process evidence, and when' })
  accessLog(@CurrentUser() user: AuthUser) {
    return this.privacy.accessLog(user);
  }

  @Delete()
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Delete your account and learning data (cannot be undone)' })
  async remove(@Body() dto: DeleteAccountDto, @CurrentUser() user: AuthUser) {
    await this.privacy.deleteAccount(user, dto.password, dto.confirmation);
  }
}
