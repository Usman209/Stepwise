import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { CohortsModule } from '../cohorts/cohorts.module';
import { LearningModule } from '../learning/learning.module';
import { AssessmentsController } from './assessments.controller';
import { AssessmentsService } from './assessments.service';

@Module({
  imports: [ContentModule, CohortsModule, LearningModule],
  controllers: [AssessmentsController],
  providers: [AssessmentsService],
})
export class AssessmentsModule {}
