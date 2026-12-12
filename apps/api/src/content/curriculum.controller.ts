import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { CurriculumService } from './curriculum.service';
import { CreateStepDto, ReorderDto, UpdateProjectDto, UpdateStepDto } from './dto/content.dto';

@ApiTags('content: projects & steps')
@ApiBearerAuth()
@Controller()
export class CurriculumController {
  constructor(private readonly curriculum: CurriculumService) {}

  @Patch('projects/:projectId')
  updateProject(
    @Param('projectId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.updateProject(id, dto, user);
  }

  @Delete('projects/:projectId')
  @HttpCode(204)
  async deleteProject(
    @Param('projectId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.curriculum.deleteProject(id, user);
  }

  @Post('projects/:projectId/steps')
  @ApiOperation({ summary: 'Add a step using the 6-part template (draft only)' })
  addStep(
    @Param('projectId', ParseUUIDPipe) id: string,
    @Body() dto: CreateStepDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.addStep(id, dto, user);
  }

  @Put('projects/:projectId/steps/order')
  @HttpCode(204)
  async reorderSteps(
    @Param('projectId', ParseUUIDPipe) id: string,
    @Body() dto: ReorderDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.curriculum.reorderSteps(id, dto, user);
  }

  @Patch('steps/:stepId')
  @ApiOperation({
    summary: 'Edit a step (draft only). checkType and checkConfig are validated together.',
  })
  updateStep(
    @Param('stepId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStepDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.updateStep(id, dto, user);
  }

  @Delete('steps/:stepId')
  @HttpCode(204)
  async deleteStep(@Param('stepId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.curriculum.deleteStep(id, user);
  }

  @Post('steps/:stepId/confirm-review')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm a human has checked this (AI-drafted) step. Required before submitting.',
  })
  confirmReview(@Param('stepId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.curriculum.confirmReview(id, user);
  }
}
