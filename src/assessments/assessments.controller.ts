import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AssessmentKind } from '../generated/prisma/client';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { SubmitAssessmentDto, UpsertAssessmentDto } from './assessment.dto';
import { AssessmentsService } from './assessments.service';

const Kind = new ParseEnumPipe(AssessmentKind);

@ApiTags('teaching: assessments')
@ApiBearerAuth()
@Controller()
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @Put('tracks/:trackId/assessments/:kind')
  @ApiOperation({
    summary: 'Create or replace the pre/post test (locked once anyone has taken it)',
  })
  upsert(
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @Param('kind', Kind) kind: AssessmentKind,
    @Body() dto: UpsertAssessmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assessments.upsert(trackId, kind, dto, user);
  }

  @Get('tracks/:trackId/assessments')
  list(@Param('trackId', ParseUUIDPipe) trackId: string, @CurrentUser() user: AuthUser) {
    return this.assessments.listForTrack(trackId, user);
  }

  @Get('cohorts/:cohortId/learning-gain')
  @ApiOperation({ summary: 'Pre vs delayed post-test: average normalized gain for the class' })
  gain(@Param('cohortId', ParseUUIDPipe) cohortId: string, @CurrentUser() user: AuthUser) {
    return this.assessments.learningGain(cohortId, user);
  }

  @Get('enrollments/:enrollmentId/assessments')
  mine(@Param('enrollmentId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.assessments.listForLearner(id, user);
  }

  @Post('enrollments/:enrollmentId/assessments/:kind/start')
  @HttpCode(200)
  @ApiOperation({ summary: 'Start (or resume) the timed, no-AI test' })
  start(
    @Param('enrollmentId', ParseUUIDPipe) id: string,
    @Param('kind', Kind) kind: AssessmentKind,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assessments.start(id, kind, user);
  }

  @Post('enrollments/:enrollmentId/assessments/:kind/submit')
  @HttpCode(200)
  submit(
    @Param('enrollmentId', ParseUUIDPipe) id: string,
    @Param('kind', Kind) kind: AssessmentKind,
    @Body() dto: SubmitAssessmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assessments.submit(id, kind, dto, user);
  }
}
