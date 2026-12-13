import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { CreateStudioStepDto, SaveDraftDto } from './dto';
import { StudioService } from './studio.service';

@ApiTags('studio')
@ApiBearerAuth()
@Controller('studio')
export class StudioController {
  constructor(private readonly studio: StudioService) {}

  @Get('steps/:stepId')
  @ApiOperation({
    summary: 'Step editor: location, versions, rubrics and permissions (editors only)',
  })
  stepOverview(@Param('stepId', ParseUUIDPipe) stepId: string, @CurrentUser() user: AuthUser) {
    return this.studio.stepOverview(stepId, user);
  }

  @Put('steps/:stepId/draft')
  @ApiOperation({ summary: 'Save the step draft (idempotent; 409 if someone saved in between)' })
  saveDraft(
    @Param('stepId', ParseUUIDPipe) stepId: string,
    @Body() dto: SaveDraftDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.studio.saveDraft(stepId, dto, user);
  }

  @Post('steps/:stepId/draft/from-legacy')
  @ApiOperation({
    summary: 'First draft of a pre-Phase-7 step, converted from its legacy config (idempotent)',
  })
  startFromLegacy(@Param('stepId', ParseUUIDPipe) stepId: string, @CurrentUser() user: AuthUser) {
    return this.studio.startFromLegacy(stepId, user);
  }

  @Post('projects/:projectId/steps')
  @ApiOperation({ summary: 'Add a step whose content is a draft version' })
  createStep(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateStudioStepDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.studio.createStep(projectId, dto, user);
  }
}
