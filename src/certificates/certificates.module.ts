import { Module } from '@nestjs/common';
import { CohortsModule } from '../cohorts/cohorts.module';
import { LearningModule } from '../learning/learning.module';
import { CertificatesController } from './certificates.controller';
import { CertificatesService } from './certificates.service';

@Module({
  imports: [LearningModule, CohortsModule],
  controllers: [CertificatesController],
  providers: [CertificatesService],
})
export class CertificatesModule {}
