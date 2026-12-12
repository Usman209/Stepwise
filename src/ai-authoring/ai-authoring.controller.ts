import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { AiAuthoringService } from './ai-authoring.service';
import { AiDraftRequestDto } from './draft-schema';

@ApiTags('content: AI drafting')
@ApiBearerAuth()
@Controller()
export class AiAuthoringController {
  constructor(private readonly authoring: AiAuthoringService) {}

  @Post('tracks/:trackId/ai-draft')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Ask the AI to draft projects and steps into this draft track (async job)',
    description:
      'Drafted steps are marked aiGenerated and must each be confirmed by a human before the track can be submitted.',
  })
  request(
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @Body() dto: AiDraftRequestDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.authoring.request(trackId, dto, user);
  }

  @Get('ai-draft-jobs/:jobId')
  @ApiOperation({ summary: 'Poll a draft job: queued → running → succeeded | failed' })
  job(@Param('jobId', ParseUUIDPipe) jobId: string, @CurrentUser() user: AuthUser) {
    return this.authoring.getJob(jobId, user);
  }
}
