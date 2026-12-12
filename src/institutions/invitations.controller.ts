import { Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser, Public } from '../common/decorators/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { InvitationsService } from './invitations.service';
import { SESSION_THROTTLE } from '../common/rate-limit';

/** Token-addressed invitation endpoints (the invitee doesn't know the institution id yet). */
@ApiTags('invitations')
@Controller('invitations')
@Throttle(SESSION_THROTTLE)
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get(':token')
  @ApiOperation({ summary: 'Preview an invitation (no sign-in needed)' })
  preview(@Param('token') token: string) {
    return this.invitations.preview(token);
  }

  @Post(':token/accept')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Accept an invitation as the signed-in user' })
  async accept(@Param('token') token: string, @CurrentUser() user: AuthUser) {
    const u = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, email: true, deletedAt: true },
    });
    if (!u || u.deletedAt) throw AppException.unauthenticated();
    return this.invitations.accept(token, u);
  }
}
