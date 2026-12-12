import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { AttemptDto, CheckInputDto, SubmissionDto } from './dto/learning.dto';
import { CheckRunsService } from './check-runs.service';
import { LearningService } from './learning.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('learning')
@ApiBearerAuth()
@Controller()
export class LearningController {
  constructor(
    private readonly learning: LearningService,
    private readonly checks: CheckRunsService,
  ) {}

  @Post('tracks/:trackId/enroll')
  @ApiOperation({
    summary: 'Enroll in a published track (201), or get your existing enrollment (200)',
    description: 'The enrollment is pinned to this revision; later revisions do not move you.',
  })
  async enroll(
    @Uuid('trackId') trackId: string,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { created, enrollment } = await this.learning.enroll(trackId, user);
    res.status(created ? 201 : 200);
    return enrollment;
  }

  @Get('me/enrollments')
  @ApiOperation({ summary: 'Your enrollments with progress' })
  mine(@CurrentUser() user: AuthUser) {
    return this.learning.listMine(user);
  }

  @Get('enrollments/:enrollmentId')
  @ApiOperation({ summary: 'Track outline with your state on every step' })
  get(@Uuid('enrollmentId') id: string, @CurrentUser() user: AuthUser) {
    return this.learning.get(id, user);
  }

  @Get('enrollments/:enrollmentId/steps/:stepId')
  @ApiOperation({
    summary: 'A step as you see it now',
    description:
      'Locked steps show only a title. "why" appears after passing. Check answers are never included.',
  })
  step(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.getStep(id, stepId, user);
  }

  @Post('enrollments/:enrollmentId/steps/:stepId/attempts')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Log an attempt (try first). Unlocks hints and checks.' })
  attempt(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @Body() dto: AttemptDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.logAttempt(id, stepId, dto, user);
  }

  @Post('enrollments/:enrollmentId/steps/:stepId/check')
  @HttpCode(202)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Run the automated check (quiz, url, github)',
    description:
      'Quiz is graded immediately. URL and GitHub checks run in the background: poll GET check-runs/:id.',
  })
  check(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @Body() dto: CheckInputDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.checks.start(id, stepId, dto, user);
  }

  @Get('check-runs/:runId')
  @ApiOperation({ summary: 'Status and result of one of your check runs' })
  run(@Uuid('runId') runId: string, @CurrentUser() user: AuthUser) {
    return this.checks.getRun(runId, user);
  }

  @Post('enrollments/:enrollmentId/steps/:stepId/timer')
  @HttpCode(200)
  @ApiOperation({ summary: 'Start the timed window of a no-AI test (idempotent)' })
  timer(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.startTimer(id, stepId, user);
  }

  @Post('enrollments/:enrollmentId/steps/:stepId/submissions')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Submit evidence for review (evidence and no-AI test steps)' })
  submit(
    @Uuid('enrollmentId') id: string,
    @Uuid('stepId') stepId: string,
    @Body() dto: SubmissionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.submit(id, stepId, dto, user);
  }
}
