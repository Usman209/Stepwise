import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { CohortsService } from './cohorts.service';
import {
  AiOverridesDto,
  CreateCohortDto,
  JoinCodeDto,
  JoinCohortDto,
  UpdateCohortDto,
  UpdateGroupDto,
} from './dto/cohort.dto';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('teaching: cohorts')
@ApiBearerAuth()
@Controller()
export class CohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  @Post('cohorts')
  @ApiOperation({ summary: 'Create a class for a published track (teacher / institution admin)' })
  create(@Body() dto: CreateCohortDto, @CurrentUser() user: AuthUser) {
    return this.cohorts.create(dto, user);
  }

  @Get('institutions/:institutionId/cohorts')
  list(@Uuid('institutionId') id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.listForInstitution(id, user);
  }

  @Get('cohorts/:cohortId')
  get(@Uuid('cohortId') id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.get(id, user);
  }

  @Patch('cohorts/:cohortId')
  update(
    @Uuid('cohortId') id: string,
    @Body() dto: UpdateCohortDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.update(id, dto, user);
  }

  @Post('cohorts/:cohortId/join-code')
  @ApiOperation({ summary: 'New class join code (shown once; replaces the previous code)' })
  joinCode(@Uuid('cohortId') id: string, @Body() dto: JoinCodeDto, @CurrentUser() user: AuthUser) {
    return this.cohorts.newJoinCode(id, dto, user);
  }

  @Post('cohorts/join')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Join a class with its code (enrolls you in its track)' })
  join(@Body() dto: JoinCohortDto, @CurrentUser() user: AuthUser) {
    return this.cohorts.join(dto.code, user);
  }

  @Put('cohorts/:cohortId/ai-mode-overrides')
  @ApiOperation({ summary: 'Override the AI mode of steps for this class' })
  overrides(
    @Uuid('cohortId') id: string,
    @Body() dto: AiOverridesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.setAiOverrides(id, dto, user);
  }

  @Get('cohorts/:cohortId/groups')
  groups(@Uuid('cohortId') id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.groups(id, user);
  }

  @Post('cohorts/:cohortId/groups/auto-assign')
  @ApiOperation({
    summary: 'Replace groups with mixed-ability groups (snake draft by pre-test score)',
  })
  autoAssign(@Uuid('cohortId') id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.autoAssign(id, user);
  }

  @Post('cohorts/:cohortId/groups/rotate-roles')
  @ApiOperation({
    summary: 'Assign builder / reviewer / fixer per project, rotating across projects',
  })
  rotate(@Uuid('cohortId') id: string, @CurrentUser() user: AuthUser) {
    return this.cohorts.rotateRoles(id, user);
  }

  @Patch('groups/:groupId')
  updateGroup(
    @Uuid('groupId') id: string,
    @Body() dto: UpdateGroupDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.updateGroup(id, dto, user);
  }

  @Put('groups/:groupId/members/:enrollmentId')
  @ApiOperation({ summary: 'Move a learner into this group' })
  move(
    @Uuid('groupId') groupId: string,
    @Uuid('enrollmentId') enrollmentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cohorts.moveMember(groupId, enrollmentId, user);
  }
}
