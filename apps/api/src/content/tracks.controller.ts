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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { PageQueryDto } from '../common/pagination/pagination';
import { TracksService } from './tracks.service';
import { WorkflowService } from './workflow.service';
import { CurriculumService } from './curriculum.service';
import {
  CreateProjectDto,
  CreateTrackDto,
  ManageTracksQueryDto,
  ReorderDto,
  RequestChangesDto,
  ReviewCommentDto,
  UpdateTrackDto,
} from './dto/content.dto';

const TrackId = () => Param('trackId', ParseUUIDPipe);

@ApiTags('content: tracks')
@ApiBearerAuth()
@Controller('tracks')
export class TracksController {
  constructor(
    private readonly tracks: TracksService,
    private readonly workflow: WorkflowService,
    private readonly curriculum: CurriculumService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a draft track (author, teacher or institution admin)' })
  create(@Body() dto: CreateTrackDto, @CurrentUser() user: AuthUser) {
    return this.tracks.create(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'Catalog: published tracks you can enroll in' })
  catalog(@Query() q: PageQueryDto, @CurrentUser() user: AuthUser) {
    return this.tracks.catalog(user, q);
  }

  @Get('manage')
  @ApiOperation({
    summary: 'Staff list of tracks in any status for one institution (or the platform catalog)',
  })
  manage(@Query() q: ManageTracksQueryDto, @CurrentUser() user: AuthUser) {
    return this.tracks.manageList(user, q);
  }

  @Get(':trackId')
  @ApiOperation({
    summary: 'Full content for staff; outline (no hints, answers or "why") for learners',
  })
  get(@TrackId() id: string, @CurrentUser() user: AuthUser) {
    return this.tracks.get(id, user);
  }

  @Patch(':trackId')
  @ApiOperation({ summary: 'Edit track details (draft only)' })
  update(@TrackId() id: string, @Body() dto: UpdateTrackDto, @CurrentUser() user: AuthUser) {
    return this.tracks.update(id, dto, user);
  }

  @Get(':trackId/readiness')
  @ApiOperation({ summary: 'What still blocks this track from review (empty list = ready)' })
  readiness(@TrackId() id: string, @CurrentUser() user: AuthUser) {
    return this.tracks.readiness(id, user);
  }

  @Get(':trackId/reviews')
  @ApiOperation({ summary: 'Approval history' })
  reviews(@TrackId() id: string, @CurrentUser() user: AuthUser) {
    return this.tracks.reviews(id, user);
  }

  @Post(':trackId/submit')
  @HttpCode(200)
  @ApiOperation({
    summary: 'draft → in_review. Fails with CONTENT_NOT_READY (with issues) if not ready.',
  })
  submit(@TrackId() id: string, @Body() dto: ReviewCommentDto, @CurrentUser() user: AuthUser) {
    return this.workflow.submit(id, user, dto.comment);
  }

  @Post(':trackId/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'in_review → published (teacher or institution admin; never authors)' })
  approve(@TrackId() id: string, @Body() dto: ReviewCommentDto, @CurrentUser() user: AuthUser) {
    return this.workflow.approve(id, user, dto.comment);
  }

  @Post(':trackId/request-changes')
  @HttpCode(200)
  @ApiOperation({ summary: 'in_review → draft with a comment for the author' })
  requestChanges(
    @TrackId() id: string,
    @Body() dto: RequestChangesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.workflow.requestChanges(id, user, dto.comment);
  }

  @Post(':trackId/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'published → archived (hidden from the catalog)' })
  archive(@TrackId() id: string, @Body() dto: ReviewCommentDto, @CurrentUser() user: AuthUser) {
    return this.workflow.archive(id, user, dto.comment);
  }

  @Post(':trackId/revise')
  @ApiOperation({ summary: 'Start a new draft revision of a published track (copies all content)' })
  revise(@TrackId() id: string, @CurrentUser() user: AuthUser) {
    return this.workflow.revise(id, user);
  }

  @Post(':trackId/projects')
  @ApiOperation({ summary: 'Add a project (draft only)' })
  addProject(@TrackId() id: string, @Body() dto: CreateProjectDto, @CurrentUser() user: AuthUser) {
    return this.curriculum.addProject(id, dto, user);
  }

  @Put(':trackId/projects/order')
  @HttpCode(204)
  async reorderProjects(
    @TrackId() id: string,
    @Body() dto: ReorderDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.curriculum.reorderProjects(id, dto, user);
  }
}
