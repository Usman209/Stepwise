import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { HintRequestDto, MentorMessageDto } from '../learning/dto/learning.dto';
import { MentorService } from './mentor.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('learning: mentor')
@ApiBearerAuth()
@Controller('enrollments/:enrollmentId/steps/:stepId')
export class MentorController {
  constructor(private readonly mentor: MentorService) {}

  @Post('hints')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Use one hint (after an attempt, within the step limit)',
    description:
      'Returns the next authored hint. With a question, the AI mentor rephrases that hint for you; ' +
      'it never sees the solution. Refused in no-AI mode (HINTS also count as AI help).',
  })
  hint(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @Body() dto: HintRequestDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mentor.requestHint(id, stepId, dto.question, user);
  }

  @Get('mentor/messages')
  @ApiOperation({ summary: 'Your chat with the mentor on this step' })
  history(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mentor.chatHistory(id, stepId, user);
  }

  @Post('mentor/messages')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Chat with the AI mentor (only on full-AI steps, after an attempt)' })
  chat(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @Body() dto: MentorMessageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mentor.chat(id, stepId, dto.message, user);
  }
}
