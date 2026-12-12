import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { QueueQueryDto, ReviewDto } from './review.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('teaching: reviews')
@ApiBearerAuth()
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('submissions')
  @ApiOperation({ summary: 'Review queue for teachers (optionally one class)' })
  queue(@Query() q: QueueQueryDto, @CurrentUser() user: AuthUser) {
    return this.reviews.teacherQueue(user, q.cohortId, q.status);
  }

  @Get('me/peer-reviews')
  @ApiOperation({ summary: "Group members' evidence waiting for your peer review" })
  peer(@CurrentUser() user: AuthUser) {
    return this.reviews.peerQueue(user);
  }

  @Get('submissions/:submissionId')
  get(@Param('submissionId', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.reviews.get(id, user);
  }

  @Post('submissions/:submissionId/reviews')
  @ApiOperation({ summary: 'Approve (step passes) or request changes (learner tries again)' })
  review(
    @Param('submissionId', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.review(id, dto, user);
  }
}
