import { Module } from '@nestjs/common';
import { CohortsModule } from '../cohorts/cohorts.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [CohortsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
