import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { CheckRunsService } from './check-runs.service';
import { LearningController } from './learning.controller';
import { LearningService } from './learning.service';
import { ProgressService } from './progress.service';

@Module({
  imports: [ContentModule],
  controllers: [LearningController],
  providers: [LearningService, ProgressService, CheckRunsService],
  exports: [ProgressService],
})
export class LearningModule {}
