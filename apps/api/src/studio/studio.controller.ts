import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import {
  CreatePoolDto,
  CreateStudioStepDto,
  PoolQuestionDto,
  PoolsQueryDto,
  RenamePoolDto,
  SaveDraftDto,
} from './dto';
import { QuestionBankService } from './question-bank.service';
import { StudioService } from './studio.service';

@ApiTags('studio')
@ApiBearerAuth()
@Controller('studio')
export class StudioController {
  constructor(
    private readonly studio: StudioService,
    private readonly bank: QuestionBankService,
  ) {}

  @Get('steps/:stepId')
  @ApiOperation({
    summary: 'Step editor: location, versions, rubrics and permissions (editors only)',
  })
  stepOverview(@Param('stepId', ParseUUIDPipe) stepId: string, @CurrentUser() user: AuthUser) {
    return this.studio.stepOverview(stepId, user);
  }

  @Get('tracks/:trackId/editor-context')
  @ApiOperation({
    summary: 'Rubrics and question pools a new step of this track can use (editors only)',
  })
  editorContext(@Param('trackId', ParseUUIDPipe) trackId: string, @CurrentUser() user: AuthUser) {
    return this.studio.editorContext(trackId, user);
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

  // ── Question bank (7a.3) ──

  @Get('pools')
  @ApiOperation({ summary: "Question pools of an institution (or the platform's); editors only" })
  pools(@Query() q: PoolsQueryDto, @CurrentUser() user: AuthUser) {
    return this.bank.list(q.institutionId ?? null, user);
  }

  @Post('pools')
  @ApiOperation({ summary: 'Create a question pool' })
  createPool(@Body() dto: CreatePoolDto, @CurrentUser() user: AuthUser) {
    return this.bank.create({ institutionId: dto.institutionId ?? null, title: dto.title }, user);
  }

  @Get('pools/:poolId')
  @ApiOperation({ summary: 'A pool with its questions and answer keys (editors only)' })
  pool(@Param('poolId', ParseUUIDPipe) poolId: string, @CurrentUser() user: AuthUser) {
    return this.bank.get(poolId, user);
  }

  @Patch('pools/:poolId')
  @ApiOperation({ summary: 'Rename a pool' })
  renamePool(
    @Param('poolId', ParseUUIDPipe) poolId: string,
    @Body() dto: RenamePoolDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bank.rename(poolId, dto.title, user);
  }

  @Delete('pools/:poolId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an empty pool (409 POOL_NOT_EMPTY otherwise)' })
  deletePool(@Param('poolId', ParseUUIDPipe) poolId: string, @CurrentUser() user: AuthUser) {
    return this.bank.remove(poolId, user);
  }

  @Post('pools/:poolId/questions')
  @ApiOperation({ summary: 'Add a complete question (with its answer key) to a pool' })
  addQuestion(
    @Param('poolId', ParseUUIDPipe) poolId: string,
    @Body() dto: PoolQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bank.addQuestion(poolId, dto.question, user);
  }

  @Put('pools/:poolId/questions/:questionId')
  @ApiOperation({ summary: 'Replace a question in a pool' })
  updateQuestion(
    @Param('poolId', ParseUUIDPipe) poolId: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: PoolQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bank.updateQuestion(poolId, questionId, dto.question, user);
  }

  @Delete('pools/:poolId/questions/:questionId')
  @ApiOperation({ summary: 'Remove a question from a pool' })
  removeQuestion(
    @Param('poolId', ParseUUIDPipe) poolId: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bank.removeQuestion(poolId, questionId, user);
  }
}
