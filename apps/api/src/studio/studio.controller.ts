import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/auth.decorators';
import { StudioService } from './studio.service';

@ApiTags('studio')
@ApiBearerAuth()
@Controller('studio')
export class StudioController {
  constructor(private readonly studio: StudioService) {}

  @Get('steps/:stepId')
  @ApiOperation({ summary: 'Step editor shell: location, versions and permissions (editors only)' })
  stepOverview(@Param('stepId', ParseUUIDPipe) stepId: string, @CurrentUser() user: AuthUser) {
    return this.studio.stepOverview(stepId, user);
  }
}
