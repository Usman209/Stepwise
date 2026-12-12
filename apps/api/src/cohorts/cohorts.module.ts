import { Module } from '@nestjs/common';
import { CohortAccessService } from './cohort-access.service';
import { CohortsController } from './cohorts.controller';
import { CohortsService } from './cohorts.service';

@Module({
  controllers: [CohortsController],
  providers: [CohortsService, CohortAccessService],
  exports: [CohortAccessService],
})
export class CohortsModule {}
