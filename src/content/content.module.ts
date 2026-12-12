import { Module } from '@nestjs/common';
import { ContentAccessService } from './content-access.service';
import { TracksService } from './tracks.service';
import { CurriculumService } from './curriculum.service';
import { WorkflowService } from './workflow.service';
import { TracksController } from './tracks.controller';
import { CurriculumController } from './curriculum.controller';

@Module({
  controllers: [TracksController, CurriculumController],
  providers: [ContentAccessService, TracksService, CurriculumService, WorkflowService],
  exports: [ContentAccessService],
})
export class ContentModule {}
