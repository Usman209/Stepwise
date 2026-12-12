import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { AuthUser, CurrentUser, Public } from '../common/decorators/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { CertificatesService } from './certificates.service';

class RevokeDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString()
  @Length(3, 500)
  reason!: string;
}

@ApiTags('teaching: certificates')
@Controller()
export class CertificatesController {
  constructor(private readonly certs: CertificatesService) {}

  @Post('enrollments/:enrollmentId/certificate')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Claim the certificate for a completed track (idempotent)' })
  issue(@Param('enrollmentId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.certs.issue(id, user);
  }

  @Get('enrollments/:enrollmentId/certificate')
  @ApiBearerAuth()
  mine(@Param('enrollmentId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.certs.mine(id, user);
  }

  @Public()
  @Get('public/certificates/:publicId')
  @ApiOperation({ summary: 'Verify a certificate (no sign-in)' })
  verify(@Param('publicId') publicId: string) {
    // Any malformed id is simply "not found", same as an unknown one.
    if (!/^[a-z2-9]{12}$/.test(publicId)) throw AppException.notFound();
    return this.certs.view(publicId);
  }

  @Post('certificates/:id/revoke')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke a certificate (institution staff)' })
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RevokeDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.certs.revoke(id, dto.reason, user);
  }
}
