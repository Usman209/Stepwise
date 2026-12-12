import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { DashboardService } from './dashboard.service';

class DecideReteachDto {
  @ApiProperty({ enum: ['approved', 'dismissed'] })
  @IsIn(['approved', 'dismissed'])
  status!: 'approved' | 'dismissed';
}

@ApiTags('teaching: dashboard')
@ApiBearerAuth()
@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('cohorts/:cohortId/progress')
  @ApiOperation({ summary: 'Progress matrix: learners x steps' })
  progress(@Param('cohortId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dashboard.progress(id, user);
  }

  @Get('cohorts/:cohortId/dashboard/stuck')
  @ApiOperation({ summary: 'Learners who may need help (signals, not verdicts)' })
  stuck(@Param('cohortId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dashboard.stuck(id, user);
  }

  @Get('cohorts/:cohortId/learners/:enrollmentId/evidence')
  @ApiOperation({ summary: "A learner's process evidence (audited)" })
  evidence(
    @Param('cohortId', ParseUUIDPipe) id: string,
    @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dashboard.evidence(id, enrollmentId, user);
  }

  @Post('cohorts/:cohortId/reteach-suggestions')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Ask the AI for re-teach ideas on steps where several learners struggle',
  })
  reteach(@Param('cohortId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dashboard.requestReteach(id, user);
  }

  @Get('cohorts/:cohortId/reteach-suggestions')
  listReteach(@Param('cohortId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dashboard.listReteach(id, user);
  }

  @Patch('reteach-suggestions/:id')
  @ApiOperation({ summary: 'Teacher approves or dismisses a suggestion' })
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideReteachDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dashboard.decideReteach(id, dto.status, user);
  }
}
